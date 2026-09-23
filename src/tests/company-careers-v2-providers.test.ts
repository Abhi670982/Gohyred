/**
 * Company Careers Crawler V2 — MULTI-PROVIDER + DISPATCHER suite (offline).
 *
 * Covers the audit-closing gaps: provider URL detection, per-provider drivers
 * (one-shot + offset-paged), registry dispatch, pagination-completeness
 * contradictions (totalFound vs short/empty page ⇒ PARTIAL), run-wide request
 * budget, and company-independent normalization across Lever/Ashby/
 * SmartRecruiters/Recruitee/Workable/Breezy/Workday.
 *
 * Pure/offline: NO DB, NO network — globalThis.fetch is stubbed.
 */
import assert from "assert";
import {
  detectBoardFromUrl,
} from "../lib/company-crawler/board/providers/detect";
import {
  planUrlDiscovery,
} from "../lib/company-crawler/board/discovery";
import {
  getBoardProviderDriver,
  isRegisteredBoardProvider,
  isBoardAttemptable,
  isSupportedBoardProvider,
  fetchBoardJobsForProvider,
  normalizeBoardJobForProvider,
  contentSignalDateKeysFor,
  SUPPORTED_BOARD_PROVIDERS,
} from "../lib/company-crawler/board/providers/registry";
import {
  resolveWorkdayCxs,
} from "../lib/company-crawler/board/providers/workday";
import {
  fetchGreenhouseBoardJobs,
} from "../lib/company-crawler/board/providers/greenhouse";
import type { BoardRowLike } from "../lib/company-crawler/board/providers/registry-types";
import { UnsupportedProviderError } from "../lib/company-crawler/board/providers/registry-types";

const realFetch = (globalThis as any).fetch;

interface MockResponse {
  status: number;
  headers: { get: (name: string) => string | null };
  json: () => Promise<unknown>;
}

function resp(status: number, body: unknown): MockResponse {
  return { status, headers: { get: () => null }, json: async () => body };
}

async function withFetchSeq(
  stubs: MockResponse[],
  fn: () => Promise<unknown>
): Promise<void> {
  let cursor = 0;
  (globalThis as any).fetch = async () => {
    const idx = Math.min(cursor, stubs.length - 1);
    cursor++;
    return stubs[idx]!;
  };
  try {
    await fn();
  } finally {
    (globalThis as any).fetch = realFetch;
  }
}

function mkBoard(overrides: Partial<BoardRowLike> = {}): BoardRowLike {
  return {
    provider: "greenhouse",
    boardId: "acme",
    companyName: null,
    companyDomain: null,
    boardUrl: null,
    providerMeta: null,
    ...overrides,
  };
}

async function runProviderTests(): Promise<void> {
  console.log("============================================================");
  console.log("=== COMPANY CAREERS V2 MULTI-PROVIDER SUITE (offline) ===");
  console.log("============================================================");

  // ── TEST 1: PROVIDER URL DETECTION (pure) ────────────────────────────────
  console.log("\n[1] detectBoardFromUrl across providers...");
  assert.deepStrictEqual(detectBoardFromUrl("https://boards.greenhouse.io/acme"), { provider: "greenhouse", boardId: "acme" });
  assert.deepStrictEqual(detectBoardFromUrl("https://job-boards.greenhouse.io/mongodb"), { provider: "greenhouse", boardId: "mongodb" });
  assert.deepStrictEqual(detectBoardFromUrl("https://jobs.lever.co/stripe/opening/1"), { provider: "lever", boardId: "stripe" });
  assert.deepStrictEqual(detectBoardFromUrl("https://kochis.lever.co"), { provider: "lever", boardId: "kochis" });
  assert.deepStrictEqual(detectBoardFromUrl("https://jobs.ashbyhq.com/linear"), { provider: "ashby", boardId: "linear" });
  assert.deepStrictEqual(detectBoardFromUrl("https://linear.ashbyhq.com"), { provider: "ashby", boardId: "linear" });
  assert.deepStrictEqual(detectBoardFromUrl("https://jobs.smartrecruiters.com/ACME1/7439999"), { provider: "smartrecruiters", boardId: "ACME1" });
  assert.deepStrictEqual(detectBoardFromUrl("https://acme.recruitee.com"), { provider: "recruitee", boardId: "acme" });
  assert.deepStrictEqual(detectBoardFromUrl("https://apply.workable.com/acme/"), { provider: "workable", boardId: "acme" });
  assert.deepStrictEqual(detectBoardFromUrl("https://acme.applytojob.com/apply"), { provider: "workable", boardId: "acme" });
  assert.deepStrictEqual(detectBoardFromUrl("https://acme.breezy.hr"), { provider: "breezy", boardId: "acme" });
  assert.deepStrictEqual(detectBoardFromUrl("https://acme-corp.wd5.myworkdayjobs.com/en-US/Jobs"), { provider: "workday", boardId: "acme-corp/Jobs" });
  assert.deepStrictEqual(detectBoardFromUrl("https://jobs.startup.example/careers"), null, "unknown host → null");
  assert.deepStrictEqual(detectBoardFromUrl(null), null);
  assert.deepStrictEqual(detectBoardFromUrl("not a url"), null);
  console.log("✅ TEST 1 PASSED: detection covers every + non-provider URLs.");

  // ── TEST 2: URL DISCOVERY PLANNER (dedupe + cap) ─────────────────────────
  console.log("\n[2] planUrlDiscovery dedupes + caps...");
  const urls = [
    "https://boards.greenhouse.io/acme",
    "https://boards.greenhouse.io/acme", // dup same board
    "https://jobs.lever.co/stripe",
    "https://nonsense.example",          // undetectable
    "https://acme.breezy.hr",
  ];
  const seeds = planUrlDiscovery(urls, new Set(), 10);
  assert.strictEqual(seeds.length, 3, "3 unique detectable boards");
  const keys = new Set(seeds.map((s) => `${s.provider}:${s.boardId}`));
  assert.ok(keys.has("greenhouse:acme") && keys.has("lever:stripe") && keys.has("breezy:acme"));
  assert.ok(seeds.every((s) => s.discoveryMethod === "CAREERS_URL"));
  const capped = planUrlDiscovery(["https://boards.greenhouse.io/a", "https://boards.greenhouse.io/b", "https://boards.greenhouse.io/c"], new Set(), 2);
  assert.strictEqual(capped.length, 2, "cap enforced");
  const skipExisting = planUrlDiscovery(["https://boards.greenhouse.io/acme"], keys, 10);
  assert.strictEqual(skipExisting.length, 0, "existing boards skipped");
  console.log("✅ TEST 2 PASSED.");

  // ── TEST 3: REGISTRY SUPPORT GATES ───────────────────────────────────────
  console.log("\n[3] registry gates (supported/registered/attemptable)...");
  assert.deepStrictEqual(SUPPORTED_BOARD_PROVIDERS, ["greenhouse", "lever", "ashby", "smartrecruiters", "recruitee", "workable", "breezy"]);
  assert.ok(["greenhouse", "lever", "ashby", "smartrecruiters", "recruitee", "workable", "breezy"].every((p) => isSupportedBoardProvider(p)));
  assert.ok(!isSupportedBoardProvider("workday"), "workday NOT auto-seeded (URL-driven only)");
  assert.ok(!isSupportedBoardProvider("icims"), "icims registered-but-no-driver");
  assert.ok(isRegisteredBoardProvider("workday"), "workday has a driver");
  assert.ok(!isRegisteredBoardProvider("oracle"), "oracle/successfactors no driver");
  assert.ok(getBoardProviderDriver("Lever")?.provider === "lever", "normalized driver lookup");
  // attemptable: workday without URL config → false (would-be UNSUPPORTED, never guessed)
  assert.strictEqual(isBoardAttemptable({ provider: "workday", boardUrl: null, providerMeta: null }), false);
  assert.strictEqual(
    isBoardAttemptable({ provider: "workday", boardUrl: "https://acme.wd5.myworkdayjobs.com/en-US/Jobs", providerMeta: null }),
    true,
    "workday with resolvable careers URL → attemptable"
  );
  assert.strictEqual(isBoardAttemptable({ provider: "greenhouse", boardUrl: null, providerMeta: null }), true);
  assert.strictEqual(contentSignalDateKeysFor("lever")[0], "updatedAt");
  console.log("✅ TEST 3 PASSED.");

  // ── TEST 4: WORKDAY CXS CONFIG RESOLUTION ────────────────────────────────
  console.log("\n[4] resolveWorkdayCxs shapes...");
  assert.deepStrictEqual(
    resolveWorkdayCxs({ boardUrl: "https://acme.wd5.myworkdayjobs.com/en-US/Jobs", providerMeta: null }),
    { host: "acme.wd5.myworkdayjobs.com", tenant: "acme", siteId: "Jobs" }
  );
  assert.deepStrictEqual(
    resolveWorkdayCxs({ boardUrl: "https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/jobs/jobs", providerMeta: null }),
    { host: "acme.wd5.myworkdayjobs.com", tenant: "acme", siteId: "jobs" }
  );
  assert.deepStrictEqual(
    resolveWorkdayCxs({ boardUrl: null, providerMeta: { host: "wd.example.com", tenant: "t", siteId: "s" } }),
    { host: "wd.example.com", tenant: "t", siteId: "s" }
  );
  assert.strictEqual(resolveWorkdayCxs({ boardUrl: null, providerMeta: null }), null);
  assert.strictEqual(resolveWorkdayCxs({ boardUrl: "https://acme.example.com/careers", providerMeta: null }), null, "non-myworkdayjobs → null");
  console.log("✅ TEST 4 PASSED.");

  // ── TEST 5: ONE-SHOT DRIVERS (Lever/Ashby/Workable) ──────────────────────
  console.log("\n[5] one-shot fetch: FULL, dedupe, cap→partial, malformed→throw...");
  const leverBoard = mkBoard({ provider: "lever", boardId: "stripe" });
  await withFetchSeq(
    [resp(200, [{ id: "a", text: "Engineer", hostedUrl: "https://jobs.lever.co/stripe/a", createdAt: 1758000000000 }, { id: "a", text: "Engineer" }, { id: "b", text: "Designer" }])],
    async () => {
      const res = await fetchBoardJobsForProvider(leverBoard, { maxJobs: 100, pageSize: 100, timeoutMs: 5000 });
      assert.strictEqual(res.rawJobs.length, 2, "one-shot dedupes ids");
      assert.strictEqual(res.partial, false, "single successful response = FULL");
      assert.strictEqual(res.pagesFetched, 1);
      const w = normalizeBoardJobForProvider("lever", res.rawJobs[0], { boardId: "stripe", companyName: "Stripe" });
      assert.ok(w, "lever normalizes");
      assert.strictEqual(w!.sourceId, "lever-stripe-a");
      assert.strictEqual(w!.company, "Stripe");
    }
  );
  // Ashby: { jobs: [...] } shape
  await withFetchSeq(
    [resp(200, { jobs: [{ id: "1", title: "PM", location: "Remote", publishedAt: "2026-09-01T00:00:00Z" }] })],
    async () => {
      const res = await fetchBoardJobsForProvider(mkBoard({ provider: "ashby", boardId: "linear" }), { maxJobs: 100, pageSize: 100, timeoutMs: 5000 });
      assert.strictEqual(res.rawJobs.length, 1);
      const w = normalizeBoardJobForProvider("ashby", res.rawJobs[0], { boardId: "linear", companyName: null });
      assert.strictEqual(w!.company, "Linear", "ashby company falls back to humanized board token");
      assert.strictEqual(w!.isRemote, true, "Remote location honored");
    }
  );
  // workable malformed → throws (never silent empty)
  await withFetchSeq([resp(200, { notjobs: [] })], async () => {
    let threw = false;
    try {
      await fetchBoardJobsForProvider(mkBoard({ provider: "workable", boardId: "acme" }), { maxJobs: 100, pageSize: 100, timeoutMs: 5000 });
    } catch (err: any) {
      threw = true;
      assert.ok(/malformed/i.test(err.message));
    }
    assert.ok(threw, "malformed one-shot throws (never [] silently)");
  });
  // explicitly empty jobs array = validated EMPTY board (NOT a throw)
  await withFetchSeq([resp(200, { jobs: [] })], async () => {
    const res = await fetchBoardJobsForProvider(mkBoard({ provider: "workable", boardId: "acme" }), { maxJobs: 100, pageSize: 100, timeoutMs: 5000 });
    assert.strictEqual(res.rawJobs.length, 0, "verified empty board");
    assert.strictEqual(res.partial, false, "empty board is complete, not partial");
  });
  // cap → partial
  await withFetchSeq(
    [resp(200, Array.from({ length: 5 }, (_, i) => ({ id: `${i}`, text: `Job ${i}` })))],
    async () => {
      const res = await fetchBoardJobsForProvider(leverBoard, { maxJobs: 2, pageSize: 100, timeoutMs: 5000 });
      assert.strictEqual(res.rawJobs.length, 2, "one-shot cap respected");
      assert.strictEqual(res.partial, true, "cap → PARTIAL (never FULL)");
      assert.strictEqual(res.maxJobsHit, true);
    }
  );
  console.log("✅ TEST 5 PASSED.");

  // ── TEST 6: SMART RECRUITERS PAGED (total stop / contradiction PARTIAL) ──
  console.log("\n[6] SmartRecruiters offset paging + totalFound contradiction...");
  const srBoard = mkBoard({ provider: "smartrecruiters", boardId: "ACME1" });
  // two full pages, total reached exactly
  await withFetchSeq(
    [
      resp(200, { content: Array.from({ length: 2 }, (_, i) => ({ id: `j${i}`, name: `Job ${i}` })), pagination: { totalFound: 2 } }),
    ],
    async () => {
      const res = await fetchBoardJobsForProvider(srBoard, { maxJobs: 100, pageSize: 2, timeoutMs: 5000 });
      assert.strictEqual(res.rawJobs.length, 2);
      assert.strictEqual(res.partial, false, "total reached → complete");
      assert.strictEqual(res.totalFound, 2);
    }
  );
  // SHORT page but provider total contradict > collected → PARTIAL (never EMPTY/FULL)
  await withFetchSeq(
    [resp(200, { content: [{ id: "only", name: "Only" }], pagination: { totalFound: 150 } })],
    async () => {
      const res = await fetchBoardJobsForProvider(srBoard, { maxJobs: 100, pageSize: 100, timeoutMs: 5000 });
      assert.strictEqual(res.rawJobs.length, 1);
      assert.strictEqual(res.partial, true, `totalFound 150 vs 1 collected must be PARTIAL`);
      assert.ok(res.error, "partial recorded with reason");
    }
  );
  // mid-pagination 500 → PARTIAL (data preserved)
  await withFetchSeq(
    [
      resp(200, { content: [{ id: "a1", name: "A" }], pagination: { totalFound: 150 } }),
      resp(500, {}),
    ],
    async () => {
      const res = await fetchBoardJobsForProvider(srBoard, { maxJobs: 100, pageSize: 1, timeoutMs: 5000, retries: 0 });
      assert.strictEqual(res.rawJobs.length, 1, "partial data kept");
      assert.strictEqual(res.partial, true, "mid-pagination error → PARTIAL");
    }
  );
  console.log("✅ TEST 6 PASSED.");

  // ── TEST 7: GREENHOUSE TOTAL-CONTRADICTION FIX (audit gap) ───────────────
  console.log("\n[7] Greenhouse totalFound contradiction → PARTIAL...");
  await withFetchSeq(
    [resp(200, { jobs: [gh(1)], meta: { total: 150 } }), resp(200, { jobs: [] })],
    async () => {
      const res = await fetchGreenhouseBoardJobs("acme", { pageSize: 100, maxJobs: 2000, retries: 0 });
      assert.strictEqual(res.rawJobs.length, 1);
      assert.strictEqual(res.partial, true, "total 150 shouted but only 1 collected → PARTIAL, never EMPTY/FULL");
      assert.ok(res.error, "contradiction surfaced in error");
    }
  );
  // meta.total reached exactly → still FULL
  await withFetchSeq(
    [resp(200, { jobs: [gh(1), gh(2)], meta: { total: 2 } })],
    async () => {
      const res = await fetchGreenhouseBoardJobs("acme", { pageSize: 100, maxJobs: 2000, retries: 0 });
      assert.strictEqual(res.partial, false);
      assert.strictEqual(res.rawJobs.length, 2);
    }
  );
  console.log("✅ TEST 7 PASSED.");

  // ── TEST 8: RUN-WIDE REQUEST BUDGET (counters + maxRequests) ─────────────
  console.log("\n[8] request budget stops a run before hitting the cap...");
  const counters = { httpRequests: 0, retries: 0 };
  await withFetchSeq(
    [
      resp(200, { jobs: Array.from({ length: 100 }, (_, i) => gh(i + 1)) }),
      resp(200, { jobs: [gh(200)] }),
    ],
    async () => {
      const res = await fetchGreenhouseBoardJobs("acme", {
        pageSize: 100,
        maxJobs: 2000,
        retries: 0,
        counters,
        maxRequests: 1,
      });
      assert.strictEqual(res.rawJobs.length, 100, "first page returned");
      assert.strictEqual(res.partial, true, "budget-stalled pagination is PARTIAL");
      assert.strictEqual(counters.httpRequests, 1, "budget exhausted BEFORE second request issued");
      assert.ok(/RUN_REQUEST_BUDGET_EXHAUSTED/i.test(res.error ?? ""), "budget reason surfaced");
    }
  );
  console.log("✅ TEST 8 PASSED.");

  // ── TEST 9: BUNDLE NORMALIZERS (recruitee/workable/breezy/sr) ─────────────
  console.log("\n[9] cross-provider normalizers → stable sourceId/company...");
  const cases: Array<{ provider: string; raw: unknown; boardId: string; expectSourceJobId: string }> = [
    { provider: "recruitee", boardId: "acme", expectSourceJobId: "77", raw: { id: 77, title: "Engineer", city: "Pune", published_at: "2026-08-01T00:00:00Z" } },
    { provider: "workable", boardId: "acme", expectSourceJobId: "abc123", raw: { shortcode: "abc123", title: "Engineer", telecommuting: true, city: "Mumbai", country: "India" } },
    { provider: "breezy", boardId: "acme", expectSourceJobId: "bzz-1", raw: { friendly_id: "bzz-1", name: "Engineer", url: "https://acme.breezy.hr/p/1", location: { name: "Bengaluru, India" } } },
    { provider: "smartrecruiters", boardId: "ACME1", expectSourceJobId: "SR-9", raw: { id: "SR-9", name: "Engineer", location: { fullLocation: "Gurugram, India" }, releasedDate: "2026-07-01T00:00:00Z" } },
    { provider: "workday", boardId: "nvidia/Jobs", expectSourceJobId: "NV-1", raw: { title: "Engineer", externalPath: "/abc/NV-1", locationsText: "Bengaluru, India" } },
  ];
  for (const c of cases) {
    const w = normalizeBoardJobForProvider(c.provider, c.raw, { boardId: c.boardId, companyName: "Acme Inc" });
    assert.ok(w, `${c.provider} normalizes`);
    assert.strictEqual(w!.sourceId, `${c.provider}-${c.boardId}-${c.expectSourceJobId}`);
    assert.strictEqual(w!.company, "Acme Inc");
    assert.ok(w!.isRemote === true || w!.location.length > 0, "worldwide location kept");
  }
  // worldwide: no India/country filters drop any job
  const lon = normalizeBoardJobForProvider("workable", { shortcode: "lon", title: "Engineer", city: "San Francisco", country: "US" }, { boardId: "acme", companyName: "Acme" });
  assert.strictEqual(lon!.country, "US", "worldwide country preserved");
  console.log("✅ TEST 9 PASSED.");

  // ── TEST 10: UNKNOWN PROVIDER / WORKDAY-OUTAGE SEMANTICS ─────────────────
  console.log("\n[10] unknown provider throws UnsupportedProviderError; workday config outage → attemptable=false...");
  let threw = false;
  try {
    await fetchBoardJobsForProvider(mkBoard({ provider: "oracle", boardId: "x" }), { maxJobs: 10, pageSize: 10, timeoutMs: 5000 });
  } catch (err: unknown) {
    threw = true;
    assert.ok(err instanceof UnsupportedProviderError, "typed UnsupportedProviderError");
    assert.strictEqual((err as UnsupportedProviderError).provider, "oracle");
  }
  assert.ok(threw, "no-driver provider must throw, never hang/fetch");
  // workday board that resolves but leave fetch to crawler gate (attemptable true)
  assert.strictEqual(
    isBoardAttemptable({ provider: "workday", boardUrl: "https://acme.wd5.myworkdayjobs.com/en-US/Jobs", providerMeta: null }),
    true
  );
  console.log("✅ TEST 10 PASSED.");

  (globalThis as any).fetch = realFetch;
  console.log("\n============================================================");
  console.log("ALL MULTI-PROVIDER V2 TESTS PASSED!");
  console.log("============================================================");
}

// local Greenhouse raw job helper
function gh(id: number | string): Record<string, unknown> {
  return { id, title: "Software Engineer", location: { name: "Remote" }, updated_at: "2026-09-01T00:00:00.000Z", first_published: "2026-08-15T00:00:00.000Z" };
}

runProviderTests().catch((err) => {
  console.error("❌ Multi-Provider Suite Failed:", err);
  process.exit(1);
});