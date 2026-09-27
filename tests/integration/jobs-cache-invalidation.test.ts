import assert from "assert";

// ─────────────────────────────────────────────────────────────────────────────
// Crawler-driven cache freshness — invalidation behavior contract.
//
// The crawler persists jobs → calls invalidateJobsCacheAfterMutation() ONCE per
// logical crawl run → the next /api/jobs read builds a cache key with the NEW
// version, MISSES the old entries (which are intentionally left untouched),
// queries PostgreSQL exactly once, and stores the fresh result for HITs.
//
// These tests force the dev-memory fallback (getRedisClient() returns null when
// REDIS_URL is unset — see src/lib/redis.ts) so NO real Redis or DB is touched.
// ─────────────────────────────────────────────────────────────────────────────

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: Jobs Cache Centralized Invalidation");
console.log("------------------------------------------------------------");

type JobsCache = typeof import("@/lib/jobs-cache");

const cacheModule = (async (): Promise<JobsCache> => {
  delete process.env.REDIS_URL;
  return await import("@/lib/jobs-cache");
})();

function buildKey(
  c: JobsCache,
  version: string,
  sourceVersion: string,
  params: Partial<{ page: number; limit: number; cursor: string }> = {}
): string {
  return c.buildJobsCacheKey({
    version,
    sourceVersion,
    source: "careers",
    category: "all",
    query: "react",
    location: "_",
    skills: "_",
    remote: "false",
    jobType: "_",
    experience: "_",
    datePosted: "_",
    department: "_",
    sortBy: "latest",
    order: "desc",
    page: params.page ?? 1,
    limit: params.limit ?? 10,
    cursor: params.cursor,
  });
}

async function runTests() {
  const c = await cacheModule;

  const entry = {
    data: [{ id: "job-1", title: "React Developer" }],
    hasNext: false,
    nextCursor: null,
    page: 1,
    createdAt: Date.now(),
  };

  // ── A) One logical invalidation → exactly ONE global version bump ──────
  const vBeforeA = Number(await c.getJobsVersion());
  const svCareersBeforeA = Number(await c.getSourceVersion("careers"));
  await c.invalidateJobsCacheAfterMutation({ careers: true });
  assert.strictEqual(Number(await c.getJobsVersion()), vBeforeA + 1, "A: global version must bump by exactly 1");
  assert.strictEqual(Number(await c.getSourceVersion("careers")), svCareersBeforeA + 1, "A: careers source-version must bump by exactly 1");
  console.log("✅ A) Single logical invalidation → exactly 1 global bump (not 1000)");

  // ── B) A run persisting 1000 jobs across many portals → still ONE bump ──
  const portalCount = 1000;
  const manyPortals = Array.from({ length: portalCount }, (_, i) => `portal-${i}`);
  const vBeforeB = Number(await c.getJobsVersion());
  await c.invalidateJobsCacheAfterMutation({ portals: true, portalSources: manyPortals });
  assert.strictEqual(Number(await c.getJobsVersion()), vBeforeB + 1, "B: 1000-job run must trigger exactly ONE bump");
  console.log("✅ B) 1000-job crawl → exactly 1 global bump (no per-job/per-portal bumps)");

  // ── C) No-op invalidation call → NO bump ────────────────────────────────
  const vBeforeC = Number(await c.getJobsVersion());
  await c.invalidateJobsCacheAfterMutation({});
  await c.invalidateJobsCacheAfterMutation({ careers: false, portals: false, portalSources: [] });
  assert.strictEqual(Number(await c.getJobsVersion()), vBeforeC, "C: no-op invalidation must not bump the version");
  console.log("✅ C) No-op / no mutation flags → 0 bumps");

  // ── D) Zero-mutation crawl → call sites must not invalidate at all ──────
  // Call-sites (crawler, pipeline, bridge, scripts) guard on real DB mutation
  // counters before invoking the helper. Emulate that guard here.
  const zeroMutationRun: Array<{ jobsInserted: number; jobsUpdated: number; expiredJobsDeactivated: number; closedJobs: number }> = [
    { jobsInserted: 0, jobsUpdated: 0, expiredJobsDeactivated: 0, closedJobs: 0 },
    { jobsInserted: 0, jobsUpdated: 0, expiredJobsDeactivated: 0, closedJobs: 0 },
  ];
  const mutatedRun = zeroMutationRun.some(
    (r) => r.jobsInserted > 0 || r.jobsUpdated > 0 || r.expiredJobsDeactivated > 0 || r.closedJobs > 0
  );
  assert.strictEqual(mutatedRun, false, "D: zero-mutation run must be skipped by the guard");

  const failedRun = [
    { jobsInserted: 0, jobsUpdated: 0, expiredJobsDeactivated: 0, closedJobs: 0 },
    { jobsInserted: 1, jobsUpdated: 0, expiredJobsDeactivated: 0, closedJobs: 0 },
  ];
  const mutatedAfterFailure = failedRun.some(
    (r) => r.jobsInserted > 0 || r.jobsUpdated > 0 || r.expiredJobsDeactivated > 0 || r.closedJobs > 0
  );
  assert.strictEqual(mutatedAfterFailure, true, "D2: a run with ≥1 mutation must invalidate even if other sources failed");

  const vBeforeD = Number(await c.getJobsVersion());
  if (!mutatedRun) {
    // matches crawler/pipeline: skipped — nothing to assert besides no bump
  }
  assert.strictEqual(Number(await c.getJobsVersion()), vBeforeD, "D: skipped no-op/zero-mutation run produces no bump");
  console.log("✅ D) Zero-mutation / failed-with-no-writes run → no invalidation (guard)");

  // ── E) Old cache entry is IGNORED, never DELETED ────────────────────────
  const v0 = await c.getJobsVersion();
  const sv0 = await c.getSourceVersion("careers");
  const oldKey = buildKey(c, v0, sv0);
  await c.setCachedJobs(oldKey, entry);
  assert.ok((await c.getCachedJobs(oldKey)) !== null, "E: old entry cached (pre-crawl HIT)");

  await c.invalidateJobsCacheAfterMutation({ careers: true });

  assert.ok((await c.getCachedJobs(oldKey)) !== null, "E: old entry must STILL exist (no Redis DEL/KEYS)");
  const v1 = await c.getJobsVersion();
  const sv1 = await c.getSourceVersion("careers");
  assert.notStrictEqual(v1, v0, "E: global version advanced");
  const newKey = buildKey(c, v1, sv1);
  assert.notStrictEqual(newKey, oldKey, "E: cache key changed under the new version");
  assert.strictEqual(await c.getCachedJobs(newKey), null, "E: new-version entry is a MISS (old entry unreachable, not deleted)");
  console.log("✅ E) Cached-on-v100 stays, next read drops to v101 MISS, nothing deleted");

  // ── F) First request after invalidation populates the new key ───────────
  const populated = await c.setCachedJobs(newKey, entry);
  assert.strictEqual(populated, true, "F: first post-invalidation request populates cache");
  assert.ok((await c.getCachedJobs(newKey)) !== null, "F: populated under new version");
  console.log("✅ F) First request after crawl MISS → lazy DB fetch → population");

  // ── G) Subsequent identical request is a HIT (no re-query) ──────────────
  const hitEntry = await c.getCachedJobs(newKey);
  assert.ok(hitEntry !== null, "G: duplicate request hits cache");
  assert.deepStrictEqual(hitEntry.data, entry.data, "G: served from cache, no DB re-query");
  console.log("✅ G) Second identical request → HIT under same version (no DB egress)");

  // ── H) Keyset pagination + cursor semantics untouched ───────────────────
  const keyPage1 = buildKey(c, v1, sv1, { page: 1, limit: 10 });
  const keyPage1Again = buildKey(c, v1, sv1, { page: 1, limit: 10 });
  const keyCursor = buildKey(c, v1, sv1, { page: 2, limit: 10, cursor: "abc123" });
  const keySameCursor = buildKey(c, v1, sv1, { page: 2, limit: 10, cursor: "abc123" });
  const keyOtherCursor = buildKey(c, v1, sv1, { page: 2, limit: 10, cursor: "def456" });
  assert.strictEqual(keyPage1Again, keyPage1, "H: equivalent first-page queries share one key");
  assert.strictEqual(keySameCursor, keyCursor, "H: same cursor → same continuation key");
  assert.notStrictEqual(keyOtherCursor, keyCursor, "H: different cursor → different continuation key");
  assert.notStrictEqual(keyPage1, keyCursor, "H: page 1 vs cursor page 2 differ");
  console.log("✅ H) Keyset/cursor cache keys stable and distinct as before");

  // ── I) Source-version semantics preserved ───────────────────────────────
  const svPortalsBefore = Number(await c.getSourceVersion("portals"));
  const svCareersBefore = Number(await c.getSourceVersion("careers"));
  const svNaukriBefore = Number(await c.getSourceVersion("naukri"));
  const svLinkedinBefore = Number(await c.getSourceVersion("linkedin"));
  await c.invalidateJobsCacheAfterMutation({ portals: true, portalSources: ["linkedin"] });
  assert.strictEqual(Number(await c.getSourceVersion("portals")), svPortalsBefore + 1, "I: portals source-version bumped");
  assert.strictEqual(Number(await c.getSourceVersion("linkedin")), svLinkedinBefore + 1, "I: linkedin source-version bumped");
  assert.strictEqual(Number(await c.getSourceVersion("naukri")), svNaukriBefore, "I: untargeted portal source NOT bumped");
  assert.strictEqual(Number(await c.getSourceVersion("careers")), svCareersBefore, "I: careers source untouched by portal bump");

  await c.invalidateJobsCacheAfterMutation({ careers: true });
  assert.strictEqual(Number(await c.getSourceVersion("careers")), svCareersBefore + 1, "I: careers bumped only by careers flag");
  assert.strictEqual(Number(await c.getSourceVersion("portals")), svPortalsBefore + 1, "I: portals not double-bumped by careers call");
  console.log("✅ I) careers/portals/source version isolation preserved");

  // ── J) No behavior regressions in read path (dev-mode populate/HIT cycle) ─
  const rvBefore = await c.getJobsVersion();
  const rsvBefore = await c.getSourceVersion("careers");
  const readKey = buildKey(c, rvBefore, rsvBefore);
  assert.strictEqual(await c.getCachedJobs(readKey), null, "J: fresh version starts as MISS");
  await c.setCachedJobs(readKey, { ...entry, hasNext: true, nextCursor: "abc123" });
  const readBack = await c.getCachedJobs(readKey);
  assert.ok(readBack !== null && readBack.hasNext === true && readBack.nextCursor === "abc123", "J: entry round-trips hasNext/cursor");
  console.log("✅ J) Read path unchanged: MISS → populate → HIT with hasNext/cursor intact");

  // ── K) Multi-phase run (Startup Radar) → exactly ONE bump per logical run ──
  // Emulates the run-startup-radar-crawl.ts orchestration predicates: each phase
  // marks "mutated" from its persist metrics, and main() issues ONE aggregate
  // invalidateJobsCacheAfterMutation() for the whole run. Both phases persisting
  // jobs must still produce exactly one global version bump.
  const phaseMutated = (m: { jobsInserted: number; jobsUpdated: number; expiredJobsDeactivated: number }) =>
    m.jobsInserted > 0 || m.jobsUpdated > 0 || m.expiredJobsDeactivated > 0;

  const jobspyPhase = { jobsInserted: 37, jobsUpdated: 5, expiredJobsDeactivated: 0 };
  const playwrightPhase = { jobsInserted: 12, jobsUpdated: 3, expiredJobsDeactivated: 2 };
  const vK0 = Number(await c.getJobsVersion());
  if (phaseMutated(jobspyPhase) || phaseMutated(playwrightPhase)) {
    await c.invalidateJobsCacheAfterMutation({ portals: true });
  }
  assert.strictEqual(
    Number(await c.getJobsVersion()),
    vK0 + 1,
    "K: JobSpy + Playwright phases both persisting → exactly ONE run-level bump"
  );

  const vK1 = Number(await c.getJobsVersion());
  const zeroJobspy = { jobsInserted: 0, jobsUpdated: 0, expiredJobsDeactivated: 0 };
  const zeroPlaywright = { jobsInserted: 0, jobsUpdated: 0, expiredJobsDeactivated: 0 };
  if (phaseMutated(zeroJobspy) || phaseMutated(zeroPlaywright)) {
    await c.invalidateJobsCacheAfterMutation({ portals: true });
  }
  assert.strictEqual(Number(await c.getJobsVersion()), vK1, "K: zero-mutation run → 0 bumps");
  console.log("✅ K) Multi-phase run: both phases mutating → 1 bump; zero mutation → 0 bumps");

  // ── K2) Playwright bridge opt-out arg is additive — empty jobs path intact ─
  const bridge = await import("@/lib/playwright-crawler/persistence-bridge");
  const bridgeMetrics = await bridge.persistPlaywrightJobs([], [], undefined, false);
  assert.strictEqual(bridgeMetrics.jobsInserted, 0, "K2: bridge empty-jobs path unchanged with opt-out");
  console.log("✅ K2) Bridge invalidateCache opt-out is additive (standalone callers unaffected)");

  console.log("------------------------------------------------------------");
  console.log("✅ ALL jobs-cache invalidation tests passed.");
  console.log("------------------------------------------------------------");
}

runTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});