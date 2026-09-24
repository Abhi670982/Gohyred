/**
 * Company Careers Crawler V2 — DISCOVERY_BOARD_MODE test suite (offline).
 *
 * Pure/offline: NO DB writes, NO Redis, NO live network. The Greenhouse driver
 * is exercised via a stubbed globalThis.fetch against its real pagination /
 * retry / termination logic. Persist planning, discovery planning, scheduling,
 * and the bounded-concurrency semaphore are all pure and tested directly.
 *
 * DB-touching orchestration (runBoardCrawl against Prisma) is intentionally
 * NOT unit-tested here; every decision inside it is covered through the pure
 * planners below, and the end-to-end run is verified separately in a staged
 * environment.
 */
import assert from "assert";
import crypto from "crypto";
import {
  isBoardCrawlerEnabled,
  getCareersCrawlerMode,
  getBoardCrawlConcurrency,
  getBoardRetryLimit,
  getBoardMaxJobs,
  parseRetryAfterSeconds,
  boundedBackoffMs,
  LEGACY_COMPANY_MODE,
  DISCOVERY_BOARD_MODE,
} from "../lib/company-crawler/board/constants";
import {
  planRegistrySeedFromMembers,
  isSupportedBoardProvider,
  SUPPORTED_BOARD_PROVIDERS,
} from "../lib/company-crawler/board/discovery";
import {
  humanizeBoardId,
  deriveExperienceLevel,
  normalizeGreenhouseBoardJob,
  fetchGreenhouseBoardJobs,
  fetchGreenhouseBoardMeta,
  deriveBoardContentSignal,
  type RawGreenhouseJob,
} from "../lib/company-crawler/board/greenhouse-v2";
import {
  planBatchPersist,
  planBoardClosures,
  withConcurrentLimit,
  type ExistingJobRow,
} from "../lib/company-crawler/board/persist";
import { selectDueBoards, computeNextEligibleCrawlAt } from "../lib/company-crawler/board/crawler";
import { type BoardJobWrite } from "../lib/company-crawler/board/types";

function ghJob(id: number | string, overrides: Record<string, unknown> = {}): RawGreenhouseJob {
  return {
    id,
    title: "Software Engineer",
    location: { name: "Bengaluru, India" },
    updated_at: "2026-09-01T00:00:00.000Z",
    first_published: "2026-08-15T00:00:00.000Z",
    absolute_url: `https://boards.greenhouse.io/acme/jobs/${id}`,
    content: "<p>Build things.</p>",
    ...overrides,
  };
}

interface MockResponse {
  ok: boolean;
  status: number;
  headers?: { get: (name: string) => string | null };
  json?: () => Promise<unknown>;
}

type MockResponder = MockResponse | ((url: string) => MockResponse);

function pagePayload(jobs: unknown[], total?: number): Record<string, unknown> {
  return total === undefined ? { jobs } : { jobs, meta: { total } };
}

function resolveMock(responder: MockResponder, url: string): unknown {
  const res = typeof responder === "function" ? responder(url) : responder;
  return {
    ok: res.ok,
    status: res.status,
    headers: { get: (name: string) => res.headers?.get(name) ?? null },
    json: res.json ?? (async () => ({})),
  };
}

function rawJobResponses(pages: Array<{ jobs: unknown[]; total?: number }>, statuses?: number[]): MockResponse[] {
  return pages.map((p, i) => ({
    ok: statuses?.[i] != null ? statuses[i]! < 400 : true,
    status: statuses?.[i] ?? 200,
    headers: { get: () => null },
    json: async () => pagePayload(p.jobs, p.total),
  }));
}

/** Installs a scripted globalThis.fetch (single response repeats, lists advance per call). */
async function withFetch(
  stub: MockResponse | MockResponder[] | null,
  fn: () => Promise<unknown>
): Promise<void> {
  const realFetch = (globalThis as any).fetch;
  try {
    if (stub !== null) {
      const list = Array.isArray(stub) ? stub : [stub];
      let cursor = 0;
      (globalThis as any).fetch = async (url: string) => {
        const idx = Math.min(cursor, list.length - 1);
        cursor++;
        return resolveMock(list[idx]!, url);
      };
    }
    await fn();
  } finally {
    (globalThis as any).fetch = realFetch;
  }
}

function mkRow(overrides: Partial<ExistingJobRow> = {}): ExistingJobRow {
  return {
    id: "row-1",
    source: "careers",
    sourceId: "greenhouse-acme-1",
    sourceJobKey: null,
    dedupeHash: null,
    fingerprint: null,
    canonicalUrlKey: null,
    title: "Software Engineer",
    company: "Acme",
    location: "Bengaluru, India",
    applyUrl: null,
    sourceUrl: null,
    postedAtDate: null,
    description: null,
    matchScore: null,
    matchedSkill: null,
    department: null,
    skills: [],
    isActive: true,
    ...overrides,
  };
}

let writeSeq = 0;
function mkWrite(overrides: Partial<BoardJobWrite> = {}): BoardJobWrite {
  writeSeq++;
  const id = `${writeSeq}`;
  return {
    title: "Software Engineer",
    company: "Acme",
    location: "Bengaluru, India",
    locationType: "onsite",
    city: "Bengaluru",
    country: "India",
    isRemote: false,
    rawSourceJobId: id,
    sourceId: `greenhouse-acme-${id}`,
    sourceJobId: `greenhouse-acme-${id}`,
    sourceUrl: `https://boards.greenhouse.io/acme/jobs/${id}`,
    applyUrl: `https://boards.greenhouse.io/acme/jobs/${id}`,
    postedAtDate: null,
    dateConfidence: "unknown" as const,
    dedupeHash: `hash-${id}`,
    sourceJobKey: `sourcejobkey-${id}`,
    canonicalUrlKey: `canonical-${id}`,
    canonicalUrl: `https://boards.greenhouse.io/acme/jobs/${id}`,
    fingerprint: `fp-${id}`,
    description: "desc",
    descriptionHtml: "<p>desc</p>",
    skills: [],
    jobType: "full_time",
    employmentType: "full_time",
    experienceLevel: "mid",
    department: "Engineering",
    category: null,
    featured: false,
    ...overrides,
  };
}

async function runCompanyCareersV2Tests() {
  const realFetch = (globalThis as any).fetch;

  console.log("============================================================");
  console.log("=== COMPANY CAREERS CRAWLER V2 SUITE (offline, board mode) ===");
  console.log("============================================================");

  // ── TEST 1: FEATURE FLAG + BOUNDED KNOBS ─────────────────────────────────
  console.log("\n[1] Feature flag + env clamp bounds...");
  const saved1 = process.env.CAREERS_BOARD_CRAWLER_ENABLED;
  const savedCon = process.env.CAREERS_BOARD_CONCURRENCY;
  const savedRet = process.env.CAREERS_BOARD_RETRIES;
  const savedMax = process.env.CAREERS_BOARD_MAX_JOBS;
  try {
    delete process.env.CAREERS_BOARD_CRAWLER_ENABLED;
    assert.strictEqual(isBoardCrawlerEnabled(), true, "default ON (V2 board mode is the default)");
    assert.strictEqual(getCareersCrawlerMode(), DISCOVERY_BOARD_MODE);
    process.env.CAREERS_BOARD_CRAWLER_ENABLED = "true";
    assert.strictEqual(isBoardCrawlerEnabled(), true);
    assert.strictEqual(getCareersCrawlerMode(), DISCOVERY_BOARD_MODE);
    process.env.CAREERS_BOARD_CRAWLER_ENABLED = "false";
    assert.strictEqual(isBoardCrawlerEnabled(), false, "explicit false opts back into legacy mode");
    assert.strictEqual(getCareersCrawlerMode(), LEGACY_COMPANY_MODE);

    process.env.CAREERS_BOARD_CONCURRENCY = "50";
    assert.strictEqual(getBoardCrawlConcurrency(), 10, "concurrency clamped to max 10");
    process.env.CAREERS_BOARD_CONCURRENCY = "-5";
    assert.strictEqual(getBoardCrawlConcurrency(), 1, "concurrency clamped to min 1");
    delete process.env.CAREERS_BOARD_CONCURRENCY;
    assert.strictEqual(getBoardCrawlConcurrency(), 4, "default concurrency 4");

    process.env.CAREERS_BOARD_RETRIES = "99";
    assert.strictEqual(getBoardRetryLimit(), 5, "retries clamped to max 5");
    process.env.CAREERS_BOARD_RETRIES = "garbage";
    assert.strictEqual(getBoardRetryLimit(), 2, "default retries 2");

    process.env.CAREERS_BOARD_MAX_JOBS = "10";
    assert.strictEqual(getBoardMaxJobs(), 100, "maxJobs clamped to min 100");
    process.env.CAREERS_BOARD_MAX_JOBS = "999999";
    assert.strictEqual(getBoardMaxJobs(), 20000, "maxJobs clamped to max 20000");
    delete process.env.CAREERS_BOARD_MAX_JOBS;
    assert.strictEqual(getBoardMaxJobs(), 2000, "default maxJobs 2000");
  } finally {
    if (saved1 !== undefined) process.env.CAREERS_BOARD_CRAWLER_ENABLED = saved1;
    else delete process.env.CAREERS_BOARD_CRAWLER_ENABLED;
    if (savedCon !== undefined) process.env.CAREERS_BOARD_CONCURRENCY = savedCon;
    else delete process.env.CAREERS_BOARD_CONCURRENCY;
    if (savedRet !== undefined) process.env.CAREERS_BOARD_RETRIES = savedRet;
    else delete process.env.CAREERS_BOARD_RETRIES;
    if (savedMax !== undefined) process.env.CAREERS_BOARD_MAX_JOBS = savedMax;
    else delete process.env.CAREERS_BOARD_MAX_JOBS;
  }
  console.log("✅ TEST 1 PASSED: flag + all bounds clamp correctly.");

  // ── TEST 2: RETRY-AFTER + BACKOFF BOUNDS ─────────────────────────────────
  console.log("\n[2] parseRetryAfterSeconds + boundedBackoffMs...");
  assert.strictEqual(parseRetryAfterSeconds(null, 5000), 5000, "missing header → fallback");
  assert.strictEqual(parseRetryAfterSeconds("2", 5000), 2000, "delay-seconds honored");
  assert.strictEqual(parseRetryAfterSeconds("10000", 5000), 300000, "delay-seconds capped at 5min");
  assert.strictEqual(parseRetryAfterSeconds("garbage", 1234), 1234, "unparseable → fallback");
  assert.ok(parseRetryAfterSeconds(new Date(Date.now() + 60_000).toUTCString(), 5000) <= 60000, "HTTP-date honored");
  const back0 = boundedBackoffMs(1000, 0, 100_000, 0);
  assert.strictEqual(back0, 1000, "base backoff attempt 0");
  const back2 = boundedBackoffMs(1000, 2, 100_000, 0);
  assert.strictEqual(back2, 4000, "exponential 4x after 2 failures");
  const cappedReturn = boundedBackoffMs(50_000, 5, 100_000, 0);
  assert.strictEqual(cappedReturn, 100_000, "backoff capped at maxMs");
  for (let i = 0; i < 200; i++) {
    const b = boundedBackoffMs(1000, 1, 10_000);
    assert.ok(b >= 0 && b <= 12000, "jittered backoff stays within sane bounds");
  }
  console.log("✅ TEST 2 PASSED: retry-after + backoff are bounded.");

  // ── TEST 3: DISCOVERY PLANNER (pure) ─────────────────────────────────────
  console.log("\n[3] planRegistrySeed supervision/dedupe...");
  const fakeRegistry = [
    { company: "Acme Corp", careersUrl: "https://acme.com/careers", atsType: "greenhouse", id: "acme", slug: "acme" },
    { company: "Beta Inc", careersUrl: "", atsType: "greenhouse", id: "beta", slug: "beta" },
    { company: "Gamma LLC", careersUrl: null, atsType: "unknown", id: "gamma", slug: "gamma" },
    { company: "Delta", careersUrl: null, atsType: "workable", id: "delta", slug: "delta" },
  ];
  const first = planRegistrySeedFromMembers(fakeRegistry as never, new Set());
  assert.strictEqual(first.added, 3, "greenhouse + workable seeded, unknown skipped");
  const keys = new Set(first.seeds.map((s) => `${s.provider}:${s.boardId}`));
  assert.ok(keys.has("greenhouse:acme") && keys.has("greenhouse:beta") && keys.has("workable:delta"));
  const second = planRegistrySeedFromMembers(fakeRegistry as never, keys);
  assert.strictEqual(second.added, 0, "idempotent — no re-seed");
  assert.ok(isSupportedBoardProvider("greenhouse"), "greenhouse supported");
  assert.ok(isSupportedBoardProvider("GreenHouse"), "provider matched case-insensitively");
  assert.ok(isSupportedBoardProvider("workable"), "workable now has an implemented driver");
  assert.ok(SUPPORTED_BOARD_PROVIDERS.includes("greenhouse"));
  assert.ok(SUPPORTED_BOARD_PROVIDERS.includes("workable"));
  console.log("✅ TEST 3 PASSED: discovery planner dedupes + skips unknowns.");

  // ── TEST 4: PURE NORMALIZE HELPERS ────────────────────────────────────────
  console.log("\n[4] humanizeBoardId + deriveExperienceLevel...");
  assert.strictEqual(humanizeBoardId("greenhouse-acme"), "Acme");
  assert.strictEqual(humanizeBoardId("swiss-re_tech"), "Swiss Re Tech");
  assert.strictEqual(humanizeBoardId(""), "Unknown Company");
  assert.strictEqual(deriveExperienceLevel("Senior Software Engineer", "full_time"), "senior");
  assert.strictEqual(deriveExperienceLevel("Software Engineer", "full_time"), "mid");
  assert.strictEqual(deriveExperienceLevel("Jr. Engineer", "full_time"), "entry");
  assert.strictEqual(deriveExperienceLevel("Principal Engineer", "full_time"), "lead");
  assert.strictEqual(deriveExperienceLevel("Marketing Intern", "internship"), "entry");
  console.log("✅ TEST 4 PASSED.");

  // ── TEST 5: NORMALIZE GREENHOUSE JOB (company NOT required) ──────────────
  console.log("\n[5] normalizeGreenhouseBoardJob — company-independent + dateless kept...");
  const board = { boardId: "acme", companyName: null as string | null };
  const w = normalizeGreenhouseBoardJob(ghJob(42), board);
  assert.ok(w, "valid raw job normalizes");
  assert.strictEqual(w!.company, "Acme", "company falls back to humanized boardId");
  assert.strictEqual(w!.sourceId, "greenhouse-acme-42");
  assert.strictEqual(w!.rawSourceJobId, "42");
  const expectedHash = crypto
    .createHash("sha256")
    .update(`careers:acme:acme:42`)
    .digest("hex");
  assert.strictEqual(w!.dedupeHash, expectedHash, "dedupeHash = sha256(careers:company:boardId:rawId)");
  assert.strictEqual(w!.sourceJobId, "greenhouse-acme-42");
  assert.ok(w!.fingerprint, "fingerprint always present");
  assert.strictEqual(w!.dateConfidence, "exact", "first_published wins → exact");
  assert.strictEqual(w!.city, "Bengaluru", "global city parsed (not India-only)");
  assert.strictEqual(w!.country, "India");

  const dateless = normalizeGreenhouseBoardJob(ghJob(43, { updated_at: "junk", first_published: "junk" }), board);
  assert.ok(dateless, "dateless job kept");
  assert.strictEqual(dateless!.postedAtDate, null, "unparseable date stays null — never faked");
  assert.strictEqual(dateless!.dateConfidence, "unknown");

  const remote = normalizeGreenhouseBoardJob(ghJob(44, { location: { name: "Remote" } }), board);
  assert.ok(remote, "remote job kept");
  assert.strictEqual(remote!.isRemote, true);
  assert.strictEqual(remote!.locationType, "remote");

  const named = normalizeGreenhouseBoardJob(ghJob(45), { boardId: "acme", companyName: "Acme Inc" });
  assert.strictEqual(named!.company, "Acme Inc", "registry company name wins over humanize");

  assert.strictEqual(normalizeGreenhouseBoardJob({ id: 1 } as RawGreenhouseJob, board), null, "missing title → null");
  assert.strictEqual(normalizeGreenhouseBoardJob({ title: "", id: 2 } as RawGreenhouseJob, board), null, "blank title → null");
  console.log("✅ TEST 5 PASSED: normalize keeps global + dateless jobs without a company.");

  // ── TEST 6: CONTENT SIGNAL ────────────────────────────────────────────────
  console.log("\n[6] deriveBoardContentSignal...");
  assert.strictEqual(deriveBoardContentSignal([]), null, "empty board → null signal");
  assert.strictEqual(deriveBoardContentSignal([ghJob(1, { updated_at: "2026-09-10T00:00:00.000Z" })]), "2026-09-10T00:00:00.000Z");
  assert.strictEqual(
    deriveBoardContentSignal([ghJob(1, { updated_at: "2026-09-01T00:00:00.000Z" }), ghJob(2, { updated_at: "2026-09-20T00:00:00.000Z" })]),
    "2026-09-20T00:00:00.000Z",
    "latest timestamp wins"
  );
  console.log("✅ TEST 6 PASSED.");

  // ── TEST 7: PAGINATION — meta.total early stop ────────────────────────────
  console.log("\n[7] fetchGreenhouseBoardJobs — meta.total early stop...");
  await withFetch(rawJobResponses([{ jobs: Array.from({ length: 100 }, (_, i) => ghJob(i + 1)), total: 100 }]), async () => {
    const res = await fetchGreenhouseBoardJobs("acme", { pageSize: 100, maxJobs: 2000 });
    assert.strictEqual(res.rawJobs.length, 100, "stops once collected >= meta.total");
    assert.strictEqual(res.pagesFetched, 1);
    assert.strictEqual(res.partial, false, "total proved → complete");
    assert.strictEqual(res.totalFound, 100);
  });
  console.log("✅ TEST 7 PASSED.");

  // ── TEST 8: PAGINATION — short page + empty page ──────────────────────────
  console.log("\n[8] Short/empty page termination...");
  await withFetch(rawJobResponses([{ jobs: Array.from({ length: 100 }, (_, i) => ghJob(i + 1)) }, { jobs: Array.from({ length: 50 }, (_, i) => ghJob(i + 101)) }]), async () => {
    const res = await fetchGreenhouseBoardJobs("acme", { pageSize: 100, maxJobs: 2000 });
    assert.strictEqual(res.rawJobs.length, 150, "short page completes the crawl");
    assert.strictEqual(res.pagesFetched, 2);
    assert.strictEqual(res.partial, false);
  });
  await withFetch(rawJobResponses([{ jobs: Array.from({ length: 100 }, (_, i) => ghJob(i + 1)) }, { jobs: [ghJob(200)] }]), async () => {
    const res = await fetchGreenhouseBoardJobs("acme", { pageSize: 100, maxJobs: 2000 });
    assert.strictEqual(res.rawJobs.length, 101, "full page followed by single job = complete");
    assert.strictEqual(res.pagesFetched, 2);
    assert.strictEqual(res.partial, false);
  });
  await withFetch(rawJobResponses([{ jobs: Array.from({ length: 100 }, (_, i) => ghJob(i + 1)) }, { jobs: [] }]), async () => {
    const res = await fetchGreenhouseBoardJobs("acme", { pageSize: 100, maxJobs: 2000 });
    assert.strictEqual(res.rawJobs.length, 100, "empty page stops cleanly");
    assert.strictEqual(res.pagesFetched, 2);
    assert.strictEqual(res.partial, false);
  });
  console.log("✅ TEST 8 PASSED.");

  // ── TEST 9: VERIFIED EMPTY vs FAILURE ─────────────────────────────────────
  console.log("\n[9] Empty board = complete EMPTY; page-1 error = board FAILURE...");
  const savedRetries = process.env.CAREERS_BOARD_RETRIES;
  process.env.CAREERS_BOARD_RETRIES = "0"; // no real backoff sleeps in tests
  try {
  await withFetch(rawJobResponses([{ jobs: [], total: 0 }]), async () => {
    const res = await fetchGreenhouseBoardJobs("acme");
    assert.strictEqual(res.rawJobs.length, 0);
    assert.strictEqual(res.totalFound, 0, "meta.total=0 proves EMPTY");
    assert.strictEqual(res.partial, false);
    assert.strictEqual(res.pagesFetched, 1);
  });
  await withFetch(rawJobResponses([{ jobs: [] }]), async () => {
    const res = await fetchGreenhouseBoardJobs("acme");
    assert.strictEqual(res.rawJobs.length, 0);
    assert.strictEqual(res.partial, false, "no total but no error on page 1 → verified EMPTY");
  });
  await withFetch(
    {
      ok: false,
      status: 500,
      headers: { get: () => null },
      json: async () => ({ error: "boom" }),
    },
    async () => {
      let threw = false;
      try {
        await fetchGreenhouseBoardJobs("acme");
      } catch (err: any) {
        threw = true;
        assert.ok(/HTTP 500/.test(err.message), "page-1 hard error throws");
      }
      assert.ok(threw, "page-1 failure MUST throw (never returns [] silently)");
    }
  );
  console.log("✅ TEST 9 PASSED: empty board verified, hard failure separated.");

  // ── TEST 10: MID-PAGINATION ERROR → PARTIAL ───────────────────────────────
  console.log("\n[10] Mid-pagination error → PARTIAL (never reconciled)...");
  await withFetch(
    rawJobResponses(
      [{ jobs: Array.from({ length: 100 }, (_, i) => ghJob(i + 1)) }, { jobs: [] }],
      [200, 500]
    ),
    async () => {
      const res = await fetchGreenhouseBoardJobs("acme", { pageSize: 100, maxJobs: 2000 });
      assert.strictEqual(res.rawJobs.length, 100, "partial data still returned (real jobs)");
      assert.strictEqual(res.partial, true, "reachable but provably incomplete");
      assert.ok(res.error, "partial recorded with error");
    }
  );
  console.log("✅ TEST 10 PASSED.");

  if (savedRetries !== undefined) process.env.CAREERS_BOARD_RETRIES = savedRetries;
  else delete process.env.CAREERS_BOARD_RETRIES;
  }
  catch (err) {
    if (savedRetries !== undefined) process.env.CAREERS_BOARD_RETRIES = savedRetries;
    else delete process.env.CAREERS_BOARD_RETRIES;
    throw err;
  }

  // ── TEST 11: MAX-JOB CEILING → PARTIAL ────────────────────────────────────
  console.log("\n[11] Hard job ceiling → PARTIAL + maxJobsHit...");
  await withFetch(rawJobResponses([{ jobs: Array.from({ length: 100 }, (_, i) => ghJob(i + 1)) }, { jobs: Array.from({ length: 100 }, (_, i) => ghJob(i + 101)) }]), async () => {
    const res = await fetchGreenhouseBoardJobs("acme", { pageSize: 100, maxJobs: 120 });
    assert.strictEqual(res.rawJobs.length, 120, "stops at ceiling");
    assert.strictEqual(res.partial, true);
    assert.strictEqual(res.maxJobsHit, true);
  });
  // Same boardId duplicates collapsed within the crawl.
  await withFetch(rawJobResponses([{ jobs: [ghJob(1), ghJob(1), ghJob(2)] }]), async () => {
    const res = await fetchGreenhouseBoardJobs("acme");
    assert.strictEqual(res.rawJobs.length, 2, "duplicate ids in a page deduped in-driver");
  });
  console.log("✅ TEST 11 PASSED.");

  // ── TEST 12: RETRY ON 429 WITH Retry-After ────────────────────────────────
  console.log("\n[12] 429 → Retry-After honored → success...");
  await withFetch(
    [
      { ok: false, status: 429, headers: { get: () => "0" }, json: async () => ({}) },
      { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ jobs: [ghJob(1)] }) },
    ],
    async () => {
      const res = await fetchGreenhouseBoardJobs("acme");
      assert.strictEqual(res.rawJobs.length, 1, "retry after 429 succeeded");
      assert.strictEqual(res.partial, false);
    }
  );
  console.log("✅ TEST 12 PASSED.");

  // ── TEST 13: BOARD META best-effort ───────────────────────────────────────
  console.log("\n[13] fetchGreenhouseBoardMeta best-effort...");
  await withFetch({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ name: "Acme Corp", website: "https://acme.com" }) }, async () => {
    const meta = await fetchGreenhouseBoardMeta("acme");
    assert.strictEqual(meta?.name, "Acme Corp");
    assert.strictEqual(meta?.website, "https://acme.com");
  });
  await withFetch({ ok: false, status: 500, headers: { get: () => null }, json: async () => ({}) }, async () => {
    const meta = await fetchGreenhouseBoardMeta("acme");
    assert.strictEqual(meta, null, "failed meta never kills a crawl");
  });
  console.log("✅ TEST 13 PASSED.");

  // ── TEST 14: BATCH PERSIST PLANNER ────────────────────────────────────────
  console.log("\n[14] planBatchPersist — create/update/revive/unchanged + world-safe...");
  let plan = planBatchPersist([], [mkWrite({})]);
  assert.strictEqual(plan.toCreate.length, 1, "brand-new job → create");
  assert.strictEqual(plan.unchanged, 0);

  const wPrev = mkWrite({});
  const rowA0 = mkRow({ id: "rowA", sourceJobKey: wPrev.sourceJobKey, dedupeHash: wPrev.dedupeHash, title: "Software Engineer", company: "Old Name" });
  plan = planBatchPersist([rowA0], [wPrev]);
  assert.strictEqual(plan.toUpdate.length, 1, "key match + changed fields → update");
  assert.strictEqual(plan.toUpdate[0]!.id, "rowA");

  // identical row → unchanged (no write at all)
  const rowA2 = mkRow({ id: "rowA", sourceJobKey: wPrev.sourceJobKey, dedupeHash: wPrev.dedupeHash, title: wPrev.title, company: wPrev.company, location: wPrev.location, description: wPrev.description, applyUrl: wPrev.applyUrl, sourceUrl: wPrev.sourceUrl, postedAtDate: wPrev.postedAtDate });
  plan = planBatchPersist([rowA2], [wPrev]);
  assert.strictEqual(plan.unchanged, 1, "identical content → unchanged");
  assert.strictEqual(plan.toUpdate.length, 0, "no write for unchanged job");

  // key/hash precedence + duplicate removal across sources
  const rowPortal = mkRow({ id: "portalRow", source: "job_portal", fingerprint: "fp-X", dedupeHash: "portal-hash" });
  plan = planBatchPersist([rowPortal], [mkWrite({ fingerprint: "fp-X", sourceJobKey: null, dedupeHash: "other-hash" })]);
  assert.strictEqual(plan.duplicatesRemoved, 1, "active OTHER-source fingerprint owner → never touch");

  const rowCareersFp = mkRow({ id: "fpRow", source: "careers", fingerprint: "fp-Y", dedupeHash: "careers-hash", title: "Old Title", sourceJobKey: null });
  plan = planBatchPersist([rowCareersFp], [mkWrite({ fingerprint: "fp-Y", sourceJobKey: null, dedupeHash: "other-hash", title: "New Title" })]);
  assert.strictEqual(plan.toUpdate.length, 1, "active careers fingerprint reused → update (cross-board one row)");
  assert.strictEqual(plan.toUpdate[0]!.id, "fpRow");

  const rowInactive = mkRow({ id: "deadRow", source: "careers", fingerprint: "fp-Z", dedupeHash: "dead-hash", isActive: false, sourceJobKey: null });
  plan = planBatchPersist([rowInactive], [mkWrite({ fingerprint: "fp-Z", sourceJobKey: null, dedupeHash: "other-hash" })]);
  assert.strictEqual(plan.toRevive.length, 1, "inactive careers fingerprint → revive, not re-create");

  // cross-board physical duplicate collapses to ONE row (both writes → same id, zero creates)
  const twoBoards = [mkWrite({ fingerprint: "fp-SAME", dedupeHash: "h1" }), mkWrite({ fingerprint: "fp-SAME", dedupeHash: "h2" })];
  plan = planBatchPersist([mkRow({ id: "shared", source: "careers", fingerprint: "fp-SAME" })], twoBoards);
  assert.strictEqual(plan.toCreate.length, 0, "no new row for postings already owned by a careers row");
  assert.strictEqual(plan.toUpdate.length, 2, "both writes route to the single shared row");
  assert.ok(plan.toUpdate.every((u) => u.id === "shared"), "same posting from two boards → one row reused");

  assert.strictEqual(planBatchPersist([], []).toCreate.length, 0, "empty crawl → no writes");
  console.log("✅ TEST 14 PASSED.");

  // ── TEST 15: BOARD CLOSURE PLANNER ────────────────────────────────────────
  console.log("\n[15] planBoardClosures — active+unseen only...");
  const rows = [
    mkRow({ id: "keep", sourceId: "greenhouse-acme-1", isActive: true }),
    mkRow({ id: "close", sourceId: "greenhouse-acme-2", isActive: true }),
    mkRow({ id: "alreadyDead", sourceId: "greenhouse-acme-3", isActive: false }),
    mkRow({ id: "foreign", sourceId: null, isActive: true }),
  ];
  const closeIds = planBoardClosures(rows, new Set(["greenhouse-acme-1", "greenhouse-acme-5"]));
  assert.deepStrictEqual(new Set(closeIds), new Set(["close"]), "only active unseen board rows closed");
  assert.strictEqual(planBoardClosures(rows, new Set(["greenhouse-acme-1", "greenhouse-acme-2", "greenhouse-acme-3"])).length, 0);
  console.log("✅ TEST 15 PASSED.");

  // ── TEST 16: BOUNDED CONCURRENCY SEMAPHORE ────────────────────────────────
  console.log("\n[16] withConcurrentLimit keeps max concurrency bounded...");
  let active = 0;
  let peak = 0;
  await withConcurrentLimit(Array.from({ length: 20 }, (_, i) => i), 3, async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
  });
  assert.strictEqual(peak, 3, "never exceeded limit=3");
  active = 0;
  peak = 0;
  await withConcurrentLimit([], 10, async () => {
    active++;
    await new Promise((r) => setTimeout(r, 1));
    active--;
  });
  assert.strictEqual(peak, 0, "empty item list is a no-op");
  console.log("✅ TEST 16 PASSED.");

  // ── TEST 17: DUE-BOARD SELECTION (incremental gate) ───────────────────────
  console.log("\n[17] selectDueBoards — due/skip/cap/order...");
  const now = new Date("2026-09-23T12:00:00Z");
  const fresh = { isEnabled: true, nextEligibleCrawlAt: new Date("2026-09-23T13:00:00Z"), lastSuccessfulCrawlAt: null, consecutiveFailures: 0 };
  const due = { isEnabled: true, nextEligibleCrawlAt: new Date("2026-09-20T00:00:00Z"), lastSuccessfulCrawlAt: null, consecutiveFailures: 0 };
  const disabled = { isEnabled: false, nextEligibleCrawlAt: new Date("2026-01-01T00:00:00Z"), lastSuccessfulCrawlAt: null, consecutiveFailures: 0 };
  const neverRan = { isEnabled: true, nextEligibleCrawlAt: null, lastSuccessfulCrawlAt: null, consecutiveFailures: 0 };
  const sel = selectDueBoards([fresh, due, disabled, neverRan], now);
  assert.strictEqual(sel.length, 2, "fresh/disabled excluded; never-ran + due included");
  assert.ok(sel.includes(neverRan) && sel.includes(due));
  const cappedSel = selectDueBoards(Array.from({ length: 250 }, () => due), now, 200);
  assert.strictEqual(cappedSel.length, 200, "cap enforced");
  console.log("✅ TEST 17 PASSED.");

  // ── TEST 18: NEXT-CRAWL SCHEDULING (pure, deterministic jitter) ───────────
  console.log("\n[18] computeNextEligibleCrawlAt — intervals + backoff cap...");
  const randCenter = () => 0.5;
  const nowT = new Date("2026-09-23T12:00:00Z");
  const ok = computeNextEligibleCrawlAt(nowT, "FULL_SUCCESS", 0, randCenter).getTime() - nowT.getTime();
  assert.strictEqual(ok, 6 * 60 * 60 * 1000, "success → 6h at jitter center");
  const okLow = computeNextEligibleCrawlAt(nowT, "FULL_SUCCESS", 0, () => 0).getTime() - nowT.getTime();
  assert.strictEqual(okLow, Math.round(6 * 60 * 60 * 1000 * 0.9), "success → -10% jitter");
  const partial = computeNextEligibleCrawlAt(nowT, "PARTIAL", 3, randCenter).getTime() - nowT.getTime();
  assert.strictEqual(partial, 2 * 60 * 60 * 1000, "partial → 2h regardless of failures");
  const fail0 = computeNextEligibleCrawlAt(nowT, "FAILED", 0, randCenter).getTime() - nowT.getTime();
  assert.strictEqual(fail0, 30 * 60 * 1000, "first failure → 30min base");
  const fail2 = computeNextEligibleCrawlAt(nowT, "FAILED", 2, randCenter).getTime() - nowT.getTime();
  assert.strictEqual(fail2, 30 * 60 * 1000 * 4, "third failure → 4x backoff");
  const capped2 = computeNextEligibleCrawlAt(nowT, "FAILED", 50, randCenter).getTime() - nowT.getTime();
  assert.strictEqual(capped2, 24 * 60 * 60 * 1000, "backoff hard-capped at 24h");
  console.log("✅ TEST 18 PASSED.");

  (globalThis as any).fetch = realFetch;
  console.log("\n============================================================");
  console.log("ALL COMPANY CAREERS CRAWLER V2 TESTS PASSED! 🎉");
  console.log("============================================================");
}

runCompanyCareersV2Tests().catch((err) => {
  console.error("❌ Company Careers V2 Suite Failed:", err);
  process.exit(1);
});