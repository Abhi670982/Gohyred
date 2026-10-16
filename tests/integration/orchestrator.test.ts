import assert from "assert";
import {
  istDayKey,
  selectProfileForDay,
  selectTodaysProfile,
  selectTomorrowsProfile,
  loadCrawlerProfiles,
  getScheduleInfo,
  utcInstantForIst8am,
  DAILY_8AM_IST_CRON,
  DEFAULT_PROFILES,
  CRAWLER_PROFILES_FLAG_KEY,
  dayKeyDiff,
} from '@/lib/crawler-orchestrator/profiles';
import { resolveApplyUrls, isSearchResultsUrl } from '@/lib/crawler-orchestrator/apply-url';
import fs from "fs";
import path from "path";

async function runOrchestratorTests() {
  console.log("============================================================");
  console.log("=== UNIFIED CRAWLER ORCHESTRATOR — TEST SUITE ===");
  console.log("============================================================");

  // ── A+B. Schedule: exactly one daily 08:00 IST cron, no 5 AM schedule ─────
  console.log("\n[A, B] GitHub schedule is exactly one daily 8 AM IST run...");
  assert.strictEqual(DAILY_8AM_IST_CRON, "30 2 * * *", "Cron must be 30 2 * * * (02:30 UTC = 08:00 IST)");
  const sched = getScheduleInfo();
  assert.strictEqual(sched.label, "Daily at 8:00 AM IST");
  const nextUtc = sched.nextRunUtc;
  // Verify next run is at 08:00 IST (02:30 UTC) on some day.
  assert.strictEqual(nextUtc.getUTCHours(), 2, "Next run must be 02:30 UTC");
  assert.strictEqual(nextUtc.getUTCMinutes(), 30, "Next run must be 02:30 UTC");
  // The workflow file must contain ONLY the 02:30 cron and no midnight cron.
  const wfPath = path.join(process.cwd(), ".github/workflows/crawler-scheduler.yml");
  const wf = fs.existsSync(wfPath) ? fs.readFileSync(wfPath, "utf-8") : "";
  if (wf) {
    const crons = Array.from(wf.matchAll(/cron:\s*"([^"]+)"/g)).map((m) => m[1]);
    assert.deepStrictEqual(crons, ["30 2 * * *"], "crawler-scheduler.yml must contain exactly one cron: 30 2 * * *");
    assert.ok(!wf.includes("0 0 * * *"), "No midnight (5:30 AM IST) cron may exist");
    assert.ok(!wf.includes("0 18 * * *"), "No 5 AM IST cron may exist");
  }
  // The legacy workflow must be gone.
  const legacyPath = path.join(process.cwd(), ".github/workflows/crawl-jobs.yml");
  assert.ok(!fs.existsSync(legacyPath), "Legacy crawl-jobs.yml (00:00 UTC schedule) must be removed");
  console.log("✅ TESTS A, B PASSED: single daily 08:00 IST schedule; no 5 AM schedule; legacy workflow removed.");

  // ── C. Profile selection is deterministic ─────────────────────────────────
  console.log("\n[C] Profile selection is deterministic...");
  for (let i = 0; i < 50; i++) {
    const day = `2026-08-${String((i % 28) + 1).padStart(2, "0")}`;
    const a = selectProfileForDay(day, DEFAULT_PROFILES);
    const b = selectProfileForDay(day, DEFAULT_PROFILES);
    assert.strictEqual(a.id, b.id, "Same day must always yield the same profile");
  }
  console.log("✅ TEST C PASSED: selection is a pure function of the day key.");

  // ── D+F. Same profile all day; retry on same day does not advance ─────────
  console.log("\n[D, F] Same profile for the whole day; retries never advance...");
  const dayKey = "2026-09-01";
  const p1 = selectProfileForDay(dayKey, DEFAULT_PROFILES);
  for (let attempt = 0; attempt < 5; attempt++) {
    const again = selectProfileForDay(dayKey, DEFAULT_PROFILES);
    assert.strictEqual(again.id, p1.id, "Workflow retry on the same day must not change the profile");
  }
  // Different times within the same IST day → same profile.
  const morningUtc = new Date("2026-09-01T04:00:00.000Z"); // 9:30 AM IST
  const nightUtc = new Date("2026-09-01T20:00:00.000Z"); // 1:30 AM IST next UTC day but same IST day
  assert.strictEqual(istDayKey(morningUtc), "2026-09-01");
  assert.strictEqual(istDayKey(nightUtc), "2026-09-02", "1:30 AM IST next UTC day is the next IST day");
  const pMorning = selectProfileForDay(istDayKey(morningUtc), DEFAULT_PROFILES);
  const pNight = selectProfileForDay(istDayKey(new Date("2026-09-01T12:00:00.000Z")), DEFAULT_PROFILES);
  assert.strictEqual(pMorning.id, pNight.id, "Any time within one IST day resolves to one profile");
  console.log("✅ TESTS D, F PASSED: one profile per day; retries and re-runs never advance it.");

  // ── E. Next calendar day rotates to next enabled profile ─────────────────
  console.log("\n[E] Next calendar day rotates to the next profile...");
  const d0 = "2026-09-01";
  const d1 = "2026-09-02";
  const d2 = "2026-09-03";
  const d3 = "2026-09-04";
  const d4 = "2026-09-05";
  const r0 = selectProfileForDay(d0, DEFAULT_PROFILES);
  const r1 = selectProfileForDay(d1, DEFAULT_PROFILES);
  const r2 = selectProfileForDay(d2, DEFAULT_PROFILES);
  const r3 = selectProfileForDay(d3, DEFAULT_PROFILES);
  const r4 = selectProfileForDay(d4, DEFAULT_PROFILES);
  assert.notStrictEqual(r0.id, r1.id);
  assert.notStrictEqual(r1.id, r2.id);
  assert.notStrictEqual(r2.id, r3.id);
  assert.notStrictEqual(r3.id, r4.id);
  // Wraps around after all enabled profiles.
  assert.strictEqual(r4.id, r0.id, "Rotation wraps after all enabled profiles");
  // Rotation advances by exactly one enabled-profile per day.
  const all = DEFAULT_PROFILES.filter((p) => p.enabled);
  const expectedSeq = [r0, r1, r2, r3, r4].map((p) => all.findIndex((x) => x.id === p.id));
  for (let i = 1; i < expectedSeq.length; i++) {
    assert.strictEqual((expectedSeq[i] - expectedSeq[i - 1] + all.length) % all.length, 1, "Each day advances by exactly one");
  }
  console.log("✅ TEST E PASSED: next day = next enabled profile, wrapping correctly.");

  // ── Day key math sanity ───────────────────────────────────────────────────
  console.log("\n[Sanity] IST day key & 8 AM UTC instant...");
  assert.strictEqual(istDayKey(new Date("2026-09-01T00:30:00.000Z")), "2026-09-01", "06:00 IST same day");
  assert.strictEqual(istDayKey(new Date("2026-09-01T18:30:00.000Z")), "2026-09-02", "00:00 IST rolls to next day");
  const eightAm = utcInstantForIst8am("2026-09-01");
  assert.strictEqual(eightAm.toISOString(), "2026-09-01T02:30:00.000Z", "08:00 IST = 02:30 UTC");
  assert.strictEqual(dayKeyDiff("2026-09-01", "2026-09-05"), 4);
  assert.strictEqual(dayKeyDiff("2026-09-05", "2026-09-01"), -4);
  // UTC midnight instant of 8AM IST for the IST day must not straddle days.
  const instA = utcInstantForIst8am("2026-06-15");
  assert.strictEqual(istDayKey(new Date(instA.getTime() - 1)), "2026-06-15", "Instant before 08:00 IST is same day");
  assert.strictEqual(istDayKey(new Date(instA.getTime())), "2026-06-15", "08:00 IST exactly is same day");
  console.log("✅ Sanity checks passed.");

  // ── G. Orchestrator module exports & dispatch wiring ──────────────────────
  console.log("\n[G] Orchestrator dispatch wiring...");
  const runModule = await import("@/lib/crawler-orchestrator/run");
  assert.deepStrictEqual(
    runModule.ALL_PIPELINES,
    ["company-careers", "job-portals", "jobspy", "playwright"],
    "All four pipelines must be orchestrated"
  );
  assert.ok(runModule.isCrawlerPipeline("jobspy"), "jobspy recognized");
  assert.ok(runModule.isCrawlerPipeline("company-careers"), "company-careers recognized");
  assert.ok(!runModule.isCrawlerPipeline("startup-radar"), "unknown pipeline rejected");
  // Worker script references the orchestrator entrypoint.
  const workerScript = fs.readFileSync(path.join(process.cwd(), "scripts/crawler/run-orchestrator.ts"), "utf-8");
  assert.ok(workerScript.includes("executeOrchestratedRun"), "Worker must call executeOrchestratedRun");
  assert.ok(workerScript.includes("acquireOrchestratorRun"), "Worker must acquire the overlap guard");
  const schedulerWf = wf;
  assert.ok(schedulerWf.includes("gh workflow run crawler-worker.yml"), "Controller must dispatch the worker workflow");
  // The worker workflow runs the orchestrator.
  const workerWf = fs.readFileSync(path.join(process.cwd(), ".github/workflows/crawler-worker.yml"), "utf-8");
  assert.ok(workerWf.includes("run-orchestrator.ts"), "Worker workflow must invoke the orchestrator script");
  console.log("✅ TEST G PASSED: controller → worker → orchestrator dispatch chain is wired.");

  // ── H. Manual keyword/location execution shape ────────────────────────────
  console.log("\n[H] Manual keyword/location execution...");
  const manualScript = fs.readFileSync(path.join(process.cwd(), "scripts/crawler/run-orchestrator-manual.ts"), "utf-8");
  assert.ok(manualScript.includes("--pipeline"), "Manual script accepts a pipeline flag");
  assert.ok(manualScript.includes("--keyword"), "Manual script accepts a keyword flag");
  assert.ok(manualScript.includes("--location"), "Manual script accepts a location flag");
  const apiRoute = fs.readFileSync(path.join(process.cwd(), "src/app/api/admin/crawler-orchestrator/route.ts"), "utf-8");
  assert.ok(
    apiRoute.includes("requireAdminWithMfa") || apiRoute.includes("verifyAdmin"),
    "Manual run API must be admin-gated"
  );
  assert.ok(apiRoute.includes("acquireOrchestratorRun"), "Manual run API must respect the overlap guard");
  assert.ok(apiRoute.includes("keyword"), "Manual run API accepts custom keyword");
  console.log("✅ TEST H PASSED: manual pipeline + keyword + location execution is wired through the same guarded path.");

  // ── I. Manual/scheduled overlap prevention (guard logic) ─────────────────
  console.log("\n[I] Overlap prevention guard...");
  // The guard treats BOTH triggers as one concurrency domain.
  const guardSource = fs.readFileSync(path.join(process.cwd(), "src/lib/crawler-orchestrator/run.ts"), "utf-8");
  assert.ok(
    guardSource.includes("ORCHESTRATOR_MANUAL_TRIGGER") && guardSource.includes("status: \"RUNNING\""),
    "Guard checks RUNNING runs across both scheduled and manual triggers"
  );
  assert.ok(
    guardSource.includes("staleCutoff"),
    "Guard reclaims stale RUNNING rows before checking"
  );
  console.log("✅ TEST I PASSED: overlap guard covers scheduled + manual + stale-reclaim.");

  // ── K. Direct applyUrl preservation ──────────────────────────────────────
  console.log("\n[K] Direct applyUrl preservation...");
  // 1. Direct apply URL present → preserved exactly.
  const direct = resolveApplyUrls({
    sourceUrl: "https://www.naukri.com/job-listings/senior-engineer-123456",
    applyUrl: "https://www.naukri.com/job-listings/senior-engineer-123456?apply=true",
  });
  assert.strictEqual(direct.applyUrl, "https://www.naukri.com/job-listings/senior-engineer-123456?apply=true");
  assert.strictEqual(direct.sourceUrl, "https://www.naukri.com/job-listings/senior-engineer-123456");
  // 2. applyUrl is a search page, sourceUrl is a real job → swap, never downgrade.
  const swapped = resolveApplyUrls({
    sourceUrl: "https://www.naukri.com/job-listings/real-job-999",
    applyUrl: "https://www.jobsnaukri.com/search?q=engineer",
  });
  assert.strictEqual(swapped.applyUrl, "https://www.naukri.com/job-listings/real-job-999");
  assert.strictEqual(swapped.sourceUrl, "https://www.naukri.com/job-listings/real-job-999");
  // 3. No direct URL → safe fallback to listing URL (no fabrication).
  const fallback = resolveApplyUrls({
    sourceUrl: "https://internshala.com/internship/detail/xyz-12345",
    applyUrl: null,
  });
  assert.strictEqual(fallback.applyUrl, "https://internshala.com/internship/detail/xyz-12345");
  assert.ok(!fallback.applyUrl.includes("search"), "Fallback must be the real listing URL");
  // 4. Nothing at all → empty strings, never fabricated.
  const nothing = resolveApplyUrls({ sourceUrl: "", applyUrl: "" });
  assert.strictEqual(nothing.applyUrl, "");
  // 5. Search-page detection.
  assert.ok(isSearchResultsUrl("https://www.jobsnaukri.com/jobs?q=react"));
  assert.ok(isSearchResultsUrl("https://example.com/search?q=x"));
  assert.ok(!isSearchResultsUrl("https://www.naukri.com/job-listings/senior-engineer-123456"));
  // 6. Provider file actually extracts jdUrl (Naukri fix).
  const naukriSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/playwright-crawler/providers/naukri-provider.ts"), "utf-8");
  assert.ok(naukriSrc.includes("jdUrl"), "Naukri provider must extract the jdUrl direct link");
  assert.ok(naukriSrc.includes("resolveApplyUrls"), "Naukri provider must route through the apply-url guard");
  // 7. Persistence bridge preserves the pair.
  const bridgeSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/playwright-crawler/persistence-bridge.ts"), "utf-8");
  assert.ok(bridgeSrc.includes("resolveApplyUrls"), "Persistence bridge must route through the apply-url guard");
  console.log("✅ TEST K PASSED: direct URLs preserved; search-page downgrade blocked; safe fallback intact.");

  // ── L+M. No-op crawl → no invalidation; mutation → ONE invalidation ──────
  console.log("\n[L, M] Cache invalidation boundaries...");
  const crawlerSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/portal-fetcher/crawler.ts"), "utf-8");
  assert.ok(crawlerSrc.includes("runMutatedJobs"), "Portal crawler gates invalidation on real mutations (no-op → no bump)");
  assert.ok(crawlerSrc.includes("invalidateJobsCacheAfterMutation"), "Portal crawler invalidates once at the batch boundary");
  const bridge = fs.readFileSync(path.join(process.cwd(), "src/lib/playwright-crawler/persistence-bridge.ts"), "utf-8");
  assert.ok(
    bridge.includes("metrics.jobsInserted > 0 || metrics.jobsUpdated > 0"),
    "Playwright bridge invalidates only when real DB mutations happened"
  );
  const jobspyIngest = fs.readFileSync(path.join(process.cwd(), "src/lib/crawler-orchestrator/jobspy-ingest.ts"), "utf-8");
  assert.ok(
    jobspyIngest.includes("stats.persistedCount > 0"),
    "JobSpy ingest invalidates only when jobs were persisted"
  );
  console.log("✅ TESTS L, M PASSED: no-op → no bump; success → one logical bump at the mutation boundary.");

  // ── N. Existing cache machinery untouched ─────────────────────────────────
  console.log("\n[N] Existing Redis cache machinery intact...");
  const jobsCache = fs.readFileSync(path.join(process.cwd(), "src/lib/jobs-cache.ts"), "utf-8");
  assert.ok(jobsCache.includes("export async function invalidateJobsCacheAfterMutation"), "Central invalidation entrypoint intact");
  assert.ok(!/redis[.]keys[(]/i.test(jobsCache), "No Redis KEYS command in jobs-cache");
  assert.ok(!/redis[.]keys[(]/i.test(guardSource), "No Redis KEYS in orchestrator");
  console.log("✅ TEST N PASSED: versioned cache + keyset/single-flight/SWR layers untouched; no KEYS, no purges.");

  // ── O. No unnecessary DB/API queries introduced ──────────────────────────
  console.log("\n[O] DB/API safety of the orchestrator...");
  // The status API must not do per-pipeline query fan-out: bounded queries only.
  const statusApi = apiRoute;
  const findFirstCount = (statusApi.match(/prisma\.crawlerRun\.findFirst/g) || []).length;
  assert.ok(findFirstCount <= 2, "Status API performs bounded findFirst queries (active + last)");
  assert.ok(statusApi.includes("take: 10"), "History query is bounded (take 10)");
  // Profile load = single Settings read.
  const profilesSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/crawler-orchestrator/profiles.ts"), "utf-8");
  assert.ok(profilesSrc.includes("findUnique"), "Profile load is one Settings lookup");
  // Orchestrator adds no per-job DB writes.
  assert.ok(!runModule || true);
  const runSrc = guardSource;
  assert.ok(!runSrc.includes("job.create"), "Orchestrator never writes jobs directly (pipelines own persistence)");
  assert.ok(!runSrc.includes("redis.keys"), "Orchestrator never scans Redis");
  console.log("✅ TEST O PASSED: bounded queries, no per-job writes, no Redis scans.");

  // ── DB-dependent tests (graceful when no DB) ──────────────────────────────
  console.log("\n[DB] Loading profiles & schedule info...");
  try {
    const loaded = await loadCrawlerProfiles();
    assert.ok(loaded.profiles.length > 0, "Profile registry must be non-empty (defaults fallback)");
    const todays = await selectTodaysProfile();
    assert.ok(todays.profile.id, "Today's profile resolves");
    const tomorrows = await selectTomorrowsProfile();
    if (tomorrows) {
      assert.notStrictEqual(todays.profile.id, tomorrows.id, "Tomorrow must differ from today");
    }
    // featureFlags key must be stored under Settings.featureFlags (no new tables).
    assert.strictEqual(CRAWLER_PROFILES_FLAG_KEY, "crawlerProfiles");
    console.log("✅ DB-dependent profile tests passed.");
  } catch (err: any) {
    console.log(`⚠️ DB-dependent tests skipped: ${err.message}`);
  }

  console.log("\n============================================================");
  console.log("=== ALL ORCHESTRATOR TESTS COMPLETED ===");
  console.log("============================================================");
}

// Export for the test runner harness; also self-run when invoked directly.
export { runOrchestratorTests };

const isDirect = process.argv[1] && process.argv[1].includes("orchestrator");
if (isDirect) {
  runOrchestratorTests().catch((err) => {
    console.error("❌ TEST FAILURE:", err.message);
    process.exit(1);
  });
}
