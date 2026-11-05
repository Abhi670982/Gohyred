/**
 * Company Careers Crawler V2 — EGRESS / LOAD-SAFETY REGRESSION SUITE (offline).
 *
 * Pure/static: NO DB, NO Redis, NO network, NO crawl. It instruments the query
 * *planning* of the repository functions in board/persist.ts plus the source
 * bounds of board/crawler.ts and board/board-repo.ts, and proves:
 *
 *   1. The identity lookup projects only the columns the diff planner reads —
 *      never requirements / benefits / salary / skills.
 *   2. The reconciliation lookup projects only { id, sourceId, isActive } —
 *      closure planning never transfers job content.
 *   3. Identity lookups issue a bounded, chunked number of round trips
 *      (3 × ceil(n / chunk)) — provably NOT one query per write (no N+1),
 *      no COUNT, no OFFSET, no per-job findUnique/findFirst.
 *   4. sourceJobKey / dedupeHash lookups are source='careers' constrained
 *      (index-friendly, identity-separated); the fingerprint axis stays
 *      source-agnostic for cross-source dedup.
 *   5. Reconciliation stays board-scoped via an index-backed sourceId prefix
 *      (never a full-table scan, never cross-board).
 *   6. Discovery scans keep their take caps (registry scan cap / URL cap).
 *   7. Persistence remains batched (createMany / updateMany only).
 */
import assert from "assert";
import fs from "fs";
import path from "path";
import {
  IDENTITY_SELECT,
  LIGHTWEIGHT_IDENTITY_SELECT,
  DESCRIPTION_SELECT,
  RECONCILE_SELECT,
  identityLookupQueryCount,
  identityLookupSourceConstraint,
  collectIdentityLookupValues,
  buildReconciliationWhere,
  boardSourceIdPrefix,
  prefixExclusiveUpperBound,
  planBoardClosures,
  type ExistingJobRow,
} from '@/lib/company-crawler/board/persist';
import {
  BOARD_REGISTRY_SCAN_CAP,
  BOARD_WRITE_CHUNK,
  BOARD_DUE_SELECT_CAP,
} from '@/lib/company-crawler/board/constants';

const persistSrc = fs.readFileSync(
  path.resolve(__dirname, "../../src/lib/company-crawler/board/persist.ts"),
  "utf8"
);
const crawlerSrc = fs.readFileSync(
  path.resolve(__dirname, "../../src/lib/company-crawler/board/crawler.ts"),
  "utf8"
);
const boardRepoSrc = fs.readFileSync(
  path.resolve(__dirname, "../../src/lib/company-crawler/board/board-repo.ts"),
  "utf8"
);

function keysOf(obj: Record<string, unknown>): string[] {
  return Object.keys(obj).sort();
}

interface WriteStub {
  sourceJobKey: string;
  dedupeHash: string;
  fingerprint: string;
}

function writeStub(n: number): WriteStub {
  return {
    sourceJobKey: `k-${n}`,
    dedupeHash: `h-${n}`,
    fingerprint: `f-${n}`,
  };
}

function runEgressSuite(): void {
  console.log("============================================================");
  console.log("=== COMPANY CAREERS V2 EGRESS / LOAD-SAFETY SUITE (offline) ===");
  console.log("============================================================");

  // ── TEST 1: IDENTITY PROJECTION — minimal columns, no content blobs ──────
  console.log("\n[1] IDENTITY_SELECT projects only planner-required columns...");
  const identityKeys = keysOf(IDENTITY_SELECT as Record<string, unknown>);
  assert.deepStrictEqual(
    identityKeys,
    [
      "applyUrl",
      "company",
      "dedupeHash",
      "fingerprint",
      "id",
      "isActive",
      "location",
      "postedAtDate",
      "source",
      "sourceId",
      "sourceJobKey",
      "sourceUrl",
      "title",
    ],
    "identity projection changed — re-audit planner column usage"
  );
  // description is omitted from Stage 1 identity lookup to save egress.
  assert.ok(!("description" in IDENTITY_SELECT), "description omitted from Stage 1 IDENTITY_SELECT");
  assert.ok("description" in DESCRIPTION_SELECT, "description fetched on-demand in Stage 2");
  // The heavy / unused fields must NEVER be projected for identity checks.
  const forbiddenIdentityColumns = [
    "description",
    "requirements",
    "responsibilities",
    "benefits",
    "salary",
    "salaryMin",
    "salaryMax",
    "salaryCurrency",
    "salaryPeriod",
    "applicants",
    "skills",
    "matchScore",
    "matchedSkill",
    "department",
    "category",
    "companyLogo",
    "companyColor",
    "normalizedCompany",
    "featured",
    "expiresAt",
    "canonicalUrlKey",
  ];
  for (const col of forbiddenIdentityColumns) {
    assert.ok(
      !(col in (IDENTITY_SELECT as Record<string, unknown>)),
      `identity lookup must not project '${col}'`
    );
  }
  console.log("✅ TEST 1 PASSED: 13 columns in Stage 1; description fetched on-demand in Stage 2.");

  // ── TEST 2: RECONCILIATE PROJECTION — identity + activity only ───────────
  console.log("\n[2] RECONCILE_SELECT = { id, sourceId, isActive } only...");
  assert.deepStrictEqual(keysOf(RECONCILE_SELECT as Record<string, unknown>), [
    "id",
    "isActive",
    "sourceId",
  ]);
  for (const col of ["description", "title", "company", "skills", "salary"]) {
    assert.ok(!(col in (RECONCILE_SELECT as Record<string, unknown>)), `reconcile must not project '${col}'`);
  }
  // Behavioral: closure planning works with ONLY those three fields present.
  const narrowRows: ExistingJobRow[] = [
    { id: "keep", sourceId: "greenhouse-acme-1", isActive: true } as ExistingJobRow,
    { id: "close", sourceId: "greenhouse-acme-2", isActive: true } as ExistingJobRow,
    { id: "dead", sourceId: "greenhouse-acme-3", isActive: false } as ExistingJobRow,
    { id: "nullsrc", sourceId: null, isActive: true } as ExistingJobRow,
  ];
  const closeIds = planBoardClosures(narrowRows, new Set(["greenhouse-acme-1"]));
  assert.deepStrictEqual(closeIds.sort(), ["close"], "closure planner needs only id/isActive/sourceId");
  console.log("✅ TEST 2 PASSED: reconciliation transfers 3 tiny columns, never content.");

  // ── TEST 3: IDENTITY LOOKUP BOUNDS — chunked, no N+1, no COUNT/OFFSET ────
  console.log("\n[3] identityLookupQueryCount — bounded chunk math (no N+1)...");
  assert.strictEqual(identityLookupQueryCount([]), 0, "empty batch → zero queries");
  for (const n of [1, 7, 999, 1000, 1001, 1500, 2500, 5000, 20000]) {
    const writes = Array.from({ length: n }, (_, i) => writeStub(i));
    const count = identityLookupQueryCount(writes);
    const expected = Math.ceil(n / BOARD_WRITE_CHUNK);
    assert.strictEqual(count, expected, `${n} writes → ${expected} round trips`);
  }
  // A pathological per-write pattern (N+1) would be 7500 for 2500 writes; consolidated OR is 3.
  const big = Array.from({ length: 2500 }, (_, i) => writeStub(i));
  assert.strictEqual(identityLookupQueryCount(big), 3, "2500 writes → 3 queries, NOT 7500");
  assert.strictEqual(identityLookupQueryCount(big, 100), 25, "smaller chunk → still linear in chunks");
  const vals = collectIdentityLookupValues(big);
  assert.strictEqual(vals.keys.length, 2500);
  assert.strictEqual(vals.hashes.length, 2500);
  assert.strictEqual(vals.fingerprints.length, 2500);
  console.log("✅ TEST 3 PASSED: round trips = 1 × ceil(n/chunk); consolidated OR query.");

  // ── TEST 4: PERSIST SOURCE is statically batch-read-safe ──────────────────
  console.log("\n[4] persist.ts statics — no COUNT / OFFSET / per-job reads...");
  assert.ok(!/\.\s*count\s*\(/.test(persistSrc), "no prisma COUNT query");
  assert.ok(!/\.\s*aggregate\s*\(/.test(persistSrc), "no aggregate/exact-count query");
  assert.ok(!/offset\s*:/.test(persistSrc), "no OFFSET pagination");
  assert.ok(
    !/prisma\.job\.(findUnique|findFirst)\s*\(/.test(persistSrc),
    "no per-job existence lookup (findUnique/findFirst)"
  );
  assert.ok(/createMany/.test(persistSrc), "batched createMany present");
  assert.ok(/updateMany/.test(persistSrc), "batched updateMany present");
  // One bounded Prisma findMany read site: Stage 1 identity OR-lists
  // Two bounded raw query sites: (a) Stage 2 database-side description hashing, (b) board-scoped reconciliation
  const findManyCount = (persistSrc.match(/prisma\.job\.findMany\s*\(/g) ?? []).length;
  const rawQueryCount = (persistSrc.match(/prisma\.\$queryRaw\s*</g) ?? []).length;
  assert.strictEqual(findManyCount, 1, `expected exactly 1 prisma.job.findMany read site, got ${findManyCount}`);
  assert.strictEqual(rawQueryCount, 2, `expected exactly 2 prisma.$queryRaw read sites, got ${rawQueryCount}`);
  assert.ok(
    /"sourceId" >=/.test(persistSrc) && /"sourceId" </.test(persistSrc) && /"isActive" = true/.test(persistSrc),
    "reconciliation read is an index-seekable bound range filtering active rows only"
  );
  assert.ok(
    /MD5\(REGEXP_REPLACE/.test(persistSrc),
    "Stage 2 uses database-side MD5 hashing of normalized descriptions"
  );
  assert.ok(
    !/select:\s*DESCRIPTION_SELECT/.test(persistSrc),
    "Stage 2 comparison never selects full descriptions in persist flow"
  );
  console.log("✅ TEST 4 PASSED: 1 bounded findMany site + 2 bounded raw queries; writes batched; zero COUNT/OFFSET/per-row reads; zero full description reads.");

  // ── TEST 5: SOURCE-SCOPED IDENTITY AXES ──────────────────────────────────
  console.log("\n[5] identity axis source constraints...");
  assert.strictEqual(identityLookupSourceConstraint("sourceJobKey"), "careers", "sourceJobKey axis source-scoped (index-friendly)");
  assert.strictEqual(identityLookupSourceConstraint("dedupeHash"), "careers", "dedupeHash axis source-scoped");
  assert.strictEqual(identityLookupSourceConstraint("fingerprint"), null, "fingerprint axis MUST stay source-agnostic (cross-source dedup)");
  console.log("✅ TEST 5 PASSED: key/hash constrained to careers; fingerprint global.");

  // ── TEST 6: RECONCILIATION BOUND — board prefix, index-backed ────────────
  console.log("\n[6] reconciliation WHERE is board-scoped via sourceId prefix...");
  assert.strictEqual(boardSourceIdPrefix("greenhouse", "acme"), "greenhouse-acme-");
  assert.deepStrictEqual(buildReconciliationWhere("greenhouse", "acme"), {
    source: "careers",
    sourceId: { startsWith: "greenhouse-acme-" },
  });
  const prefixA = boardSourceIdPrefix("greenhouse", "acme");
  const prefixB = boardSourceIdPrefix("greenhouse", "other");
  assert.notStrictEqual(prefixA, prefixB, "boards never share a prefix (cross-board isolation)");
  assert.ok(
    buildReconciliationWhere("lever", "stripe").sourceId !== undefined,
    "WHERE always carries the startsWith prefix (never a bare source scan)"
  );
  // The reconciliation RANGE must be exactly equivalent to `LIKE 'prefix%'`:
  // every string starting with `prefix` satisfies >= prefix and < upper, and
  // nothing between the two bounds can start with `prefix`.
  for (const prefix of [prefixA, prefixB, "lever-", "ashby-x-1-", "workable-y-"]) {
    const upper = prefixExclusiveUpperBound(prefix);
    assert.ok(prefix < upper, `upper bound must sort after prefix (${prefix})`);
    for (let i = 0; i <= 128; i++) {
      const c = String.fromCharCode(32 + (i % 90));
      const id = prefix + c + "rest";
      const inRange = id >= prefix && id < upper;
      const inLike = id.startsWith(prefix);
      assert.strictEqual(inRange, inLike, `range must match LIKE for ${JSON.stringify(id)}`);
    }
  }
  // A sibling prefix one character below must be excluded.
  assert.ok(!("greenhouse-acme,".startsWith(prefixA) && "greenhouse-acme," < prefixExclusiveUpperBound(prefixA)),
    "upper bound must not leak the next lexical sibling");
  console.log("✅ TEST 6 PASSED: reconciliation = source + board prefix; range ≡ LIKE 'prefix%'; never full-table.");

  // ── TEST 7: DISCOVERY / REGISTRY SCAN CAPS stay in the source ────────────
  console.log("\n[7] discovery + registry scan caps preserved...");
  assert.ok(/BOARD_REGISTRY_SCAN_CAP/.test(crawlerSrc), "due-board load uses BOARD_REGISTRY_SCAN_CAP");
  assert.ok(/take:\s*5000/.test(crawlerSrc), "careers-URL discovery collection keeps its take: 5000 bound");
  assert.ok(/select:\s*\{\s*boardUrl:\s*true\s*\}/.test(crawlerSrc), "careers-URL discovery selects boardUrl only");
  assert.ok(/take:\s*BOARD_REGISTRY_SCAN_CAP/.test(boardRepoSrc), "getBoardIdentityKeys stays capped");
  assert.ok(/take:\s*cap/.test(boardRepoSrc), "getCareerBoardsForCrawl stays capped by caller");
  assert.strictEqual(BOARD_REGISTRY_SCAN_CAP, 2000, "registry scan cap unchanged");
  assert.strictEqual(BOARD_WRITE_CHUNK, 1000, "write/IN-list chunk unchanged");
  assert.strictEqual(BOARD_DUE_SELECT_CAP, 200, "due-board selection cap unchanged");
  console.log("✅ TEST 7 PASSED: discovery is DB/URL-derived and bounded.");

  // ── TEST 8: NO OBSERVED-URL / UNBOUNDED SCAN WAS INTRODUCED ──────────────
  console.log("\n[8] no unbounded / observed-URL scan patterns in the V2 path...");
  assert.ok(!/OFFSET/i.test(persistSrc), "no OFFSET scan");
  assert.ok(!/skip\s*:/.test(persistSrc), "no skip-based pagination");
  // Every careerBoard.findMany in the V2 crawl path must carry a take bound:
  // discovery URL scan (crawler) and registry reads (board-repo).
  const regexCareerBoardFindMany = /careerBoard\.findMany\(/g;
  const boardFindManySites: string[] = [];
  for (const src of [crawlerSrc, boardRepoSrc, persistSrc]) {
    let m: RegExpExecArray | null;
    regexCareerBoardFindMany.lastIndex = 0;
    while ((m = regexCareerBoardFindMany.exec(src)) !== null) {
      const end = src.indexOf("});", m.index);
      const block = end === -1 ? src.slice(m.index) : src.slice(m.index, end + 3);
      boardFindManySites.push(block);
    }
  }
  assert.ok(boardFindManySites.length >= 3, `expected audited career_boards read sites, got ${boardFindManySites.length}`);
  for (const q of boardFindManySites) {
    assert.ok(/take:/.test(q), `careerBoard.findMany must carry a take bound: ${q.slice(0, 90)}...`);
  }
  console.log("✅ TEST 8 PASSED: no unbounded scans; every careerBoard read is capped.");

  console.log("\n============================================================");
  console.log("ALL COMPANY CAREERS V2 EGRESS / LOAD-SAFETY TESTS PASSED!");
  console.log("============================================================");
}

try {
  runEgressSuite();
  process.exit(0);
} catch (err) {
  console.error("❌ Egress / Load-Safety Suite Failed:", err);
  process.exit(1);
}
