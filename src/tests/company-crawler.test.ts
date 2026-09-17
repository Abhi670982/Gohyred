import assert from "assert";
import { prisma } from "../lib/prisma";
import {
  acquireCompanyCrawlerLock,
  releaseCompanyCrawlerLock,
  getCompanyCrawlerLockOwner,
  COMPANY_CRAWLER_LOCK_KEY,
  __forceExpireDevCompanyCrawlerLockForTests,
} from "../lib/company-crawler/lock";
import {
  isTransientError,
  classifyCompanyError,
  extractHttpStatus,
} from "../lib/company-crawler/errors";
import { deriveCompanyCrawlRunStatus } from "../lib/company-crawler/service";
import {
  getCompanyFetchConcurrency,
  getCompanyFetchRetryLimit,
  COMPANY_CAREER_TRIGGERS,
} from "../lib/company-crawler/constants";
import { parseSerpDate } from "../lib/adapters/careers";
import {
  beginCompanyCrawlerLiveRun,
  updateCompanyCrawlerLiveRunProgress,
  finalizeCompanyCrawlerLiveRun,
  getCompanyCrawlerLiveStatus,
  clearCompanyCrawlerLiveStatus,
  __resetCompanyCrawlerLiveStatusForTests,
  COMPANY_CRAWLER_LIVE_STATUS_KEY,
} from "../lib/company-crawler/live-status";
import {
  selectCompanyReconcileTargets,
  planCompanyClosures,
} from "../lib/job-reconciliation";

async function runCompanyCrawlerTests() {
  console.log("============================================================");
  console.log("=== COMPANY SITES CRAWLER UNIT TEST SUITE (offline) ===");
  console.log("============================================================");

  const savedRedisUrl = process.env.REDIS_URL;
  delete process.env.REDIS_URL; // Force in-proc lock fallback (dev parity)

  try {
    // ── TEST 1: DISTRIBUTED LOCK (DEV FALLBACK) ─────────────────────────────
    console.log("\n[1] Testing distributed lock acquire/release/ownership...");

    const acq1 = await acquireCompanyCrawlerLock("run-A");
    assert.strictEqual(acq1.acquired, true, "First owner must acquire the lock");
    assert.strictEqual(acq1.owner, "run-A", "Acquired lock must be owned by run-A");

    const acq2 = await acquireCompanyCrawlerLock("run-B");
    assert.strictEqual(acq2.acquired, false, "Second owner must be rejected while lock is held");
    assert.strictEqual(acq2.owner, "run-A", "Rejected acquire must report current owner");

    const acq3 = await acquireCompanyCrawlerLock("run-A");
    assert.strictEqual(acq3.acquired, true, "Same owner re-acquire is idempotent/re-entrant");

    const ownerWhileHeld = await getCompanyCrawlerLockOwner();
    assert.strictEqual(ownerWhileHeld, "run-A", "getOwner must reflect the live lock");

    // Wrong-owner release must NOT clear another owner's lock.
    await releaseCompanyCrawlerLock("run-B");
    const stillHeld = await getCompanyCrawlerLockOwner();
    assert.strictEqual(stillHeld, "run-A", "Wrong-owner release must be a no-op");

    await releaseCompanyCrawlerLock("run-A");
    const ownerAfterRelease = await getCompanyCrawlerLockOwner();
    assert.strictEqual(ownerAfterRelease, null, "Correct-owner release must clear the lock");

    // Lock key sanity (DevDouble-check the fixed key)
    assert.strictEqual(COMPANY_CRAWLER_LOCK_KEY, "company-crawler:lock");

    console.log("✅ TEST 1 PASSED: lock honors single-ownership + owner-scoped release.");

    // ── TEST 2: TRANSIENT vs PERMANENT ERROR CLASSIFICATION ─────────────────
    console.log("\n[2] Testing transient/permanent error classification...");

    assert.strictEqual(isTransientError(new Error("HTTP 429")), true, "429 is transient");
    assert.strictEqual(isTransientError(new Error("HTTP 502")), true, "502 is transient");
    assert.strictEqual(isTransientError(new Error("HTTP 503")), true, "503 is transient");
    assert.strictEqual(isTransientError(new Error("Fetch timeout after 10000 ms")), true, "timeout is transient");
    assert.strictEqual(isTransientError(new Error("socket hang up")), true, "socket hang up is transient");

    assert.strictEqual(isTransientError(new Error("HTTP 400")), false, "400 is permanent");
    assert.strictEqual(isTransientError(new Error("HTTP 401")), false, "401 is permanent");
    assert.strictEqual(isTransientError(new Error("HTTP 403")), false, "403 is permanent");
    assert.strictEqual(isTransientError(new Error("HTTP 404")), false, "404 is permanent");
    assert.strictEqual(isTransientError(new Error("Unexpected token 'o'")), false, "malformed payload is permanent");

    assert.strictEqual(extractHttpStatus("HTTP 404"), 404, "extractHttpStatus must parse HTTP nnn");
    console.log("✅ TEST 2 PASSED: only timeout/429/5xx are retried — never 4xx/malformed.");

    // ── TEST 3: ERROR CATEGORY DERIVATION ───────────────────────────────────
    console.log("\n[3] Testing error category mapping...");
    assert.strictEqual(classifyCompanyError(new Error("HTTP 429 Too Many Requests")), "RATE_LIMIT");
    assert.strictEqual(classifyCompanyError(new Error("HTTP 404")), "NOT_FOUND");
    assert.strictEqual(classifyCompanyError(new Error("HTTP 401 Unauthorized")), "UNAUTHORIZED");
    assert.strictEqual(classifyCompanyError(new Error("HTTP 500")), "HTTP_ERROR");
    assert.strictEqual(classifyCompanyError(new Error("Failed to fetch (network error)")), "NETWORK");
    assert.strictEqual(classifyCompanyError(new Error("Aborted due to timeout")), "TIMEOUT");
    assert.strictEqual(classifyCompanyError(new Error("something else")), "UNKNOWN");
    console.log("✅ TEST 3 PASSED: categories derived deterministically from error payloads.");

    // ── TEST 4: SerpAPI human-relative POSTED_AT PARSING ────────────────────
    console.log("\n[4] Testing SerpAPI posted_at parsing (no crawl-time fakes)...");
    const now = Date.now();

    const tenHoursAgo = new Date(parseSerpDate("10 hours ago")!).getTime();
    assert.ok(Math.abs(now - tenHoursAgo - 10 * 3600_000) < 5 * 60_000, "10 hours ago must resolve near 10h back");

    const twoDaysAgo = new Date(parseSerpDate("2 days ago")!).getTime();
    assert.ok(Math.abs(now - twoDaysAgo - 2 * 24 * 3600_000) < 5 * 60_000, "2 days ago must resolve near 48h back");

    const oneWeekAgo = new Date(parseSerpDate("1 week ago")!).getTime();
    assert.ok(Math.abs(now - oneWeekAgo - 7 * 24 * 3600_000) < 5 * 60_000, "1 week ago must resolve near 7d back");

    const today = new Date(parseSerpDate("today")!).getTime();
    assert.ok(Math.abs(now - today) < 60_000, "today must resolve to ~now");

    const yesterday = new Date(parseSerpDate("yesterday")!).getTime();
    assert.ok(Math.abs(now - yesterday - 24 * 3600_000) < 5 * 60_000, "yesterday must resolve near 24h back");

    assert.strictEqual(parseSerpDate(undefined), undefined, "No posted_at must stay dateless (undefined)");
    assert.strictEqual(parseSerpDate("gibberish text"), undefined, "Unparseable relative text stays dateless");
    assert.ok(
      parseSerpDate("2024-05-01T10:00:00.000Z"),
      "Absolute ISO timestamps still parse"
    );
    console.log("✅ TEST 4 PASSED: relative text parses to real dates; unknown stays dateless.");

    // ── TEST 5: RUN STATUS DECISION (PURE) ──────────────────────────────────
    console.log("\n[5] Testing run status derivation (SUCCESS / PARTIAL / FAILED)...");
    assert.strictEqual(
      deriveCompanyCrawlRunStatus({ pipelineSuccess: true, companyFailed: 0, companySuccess: 5, companyAttempted: 5 }),
      "SUCCESS"
    );
    assert.strictEqual(
      deriveCompanyCrawlRunStatus({ pipelineSuccess: true, companyFailed: 0, companySuccess: 0, companyAttempted: 5 }),
      "SUCCESS",
      "SUCCESS-with-0-jobs is a valid outcome"
    );
    assert.strictEqual(
      deriveCompanyCrawlRunStatus({ pipelineSuccess: true, companyFailed: 2, companySuccess: 3, companyAttempted: 5 }),
      "PARTIAL_SUCCESS"
    );
    assert.strictEqual(
      deriveCompanyCrawlRunStatus({ pipelineSuccess: true, companyFailed: 5, companySuccess: 0, companyAttempted: 5 }),
      "FAILED",
      "All-attempted-failed must hard-fail the run"
    );
    assert.strictEqual(
      deriveCompanyCrawlRunStatus({ pipelineSuccess: false, companyFailed: 0, companySuccess: 0, companyAttempted: 0 }),
      "FAILED",
      "Pipeline failure always fails the run"
    );
    assert.strictEqual(
      deriveCompanyCrawlRunStatus({ pipelineSuccess: true, companyFailed: 0, companySuccess: 0, companyAttempted: 0 }),
      "SUCCESS",
      "Zero attempted companies cannot fail"
    );
    console.log("✅ TEST 5 PASSED: status decision is deterministic and SAFE.");

    // ── TEST 6: ENV CONFIG BOUNDS ───────────────────────────────────────────
    console.log("\n[6] Testing bounded config parsing...");
    const savedConcurrency = process.env.COMPANY_CAREER_CONCURRENCY;
    const savedRetries = process.env.COMPANY_CAREER_RETRIES;

    delete process.env.COMPANY_CAREER_CONCURRENCY;
    delete process.env.COMPANY_CAREER_RETRIES;
    assert.strictEqual(getCompanyFetchConcurrency(), 10, "Default concurrency is 10");
    assert.strictEqual(getCompanyFetchRetryLimit(), 3, "Default retry limit is 3");

    process.env.COMPANY_CAREER_CONCURRENCY = "4";
    process.env.COMPANY_CAREER_RETRIES = "0";
    assert.strictEqual(getCompanyFetchConcurrency(), 4, "Concurrency reads env");
    assert.strictEqual(getCompanyFetchRetryLimit(), 0, "Retry limit 0 = no retries");

    process.env.COMPANY_CAREER_CONCURRENCY = "garbage";
    assert.strictEqual(getCompanyFetchConcurrency(), 10, "Invalid concurrency falls back to 10");

    if (savedConcurrency !== undefined) process.env.COMPANY_CAREER_CONCURRENCY = savedConcurrency;
    else delete process.env.COMPANY_CAREER_CONCURRENCY;
    if (savedRetries !== undefined) process.env.COMPANY_CAREER_RETRIES = savedRetries;
    else delete process.env.COMPANY_CAREER_RETRIES;

    assert.ok(COMPANY_CAREER_TRIGGERS.includes("COMPANY_CAREER_ADMIN"), "Admin trigger marker registered");
    assert.ok(COMPANY_CAREER_TRIGGERS.includes("COMPANY_CAREER_SCHEDULED"), "Scheduled trigger marker registered");
    console.log("✅ TEST 6 PASSED: env bounds hold with safe defaults.");

    // ── TEST 7: CONCURRENCY — EXACTLY ONE CRAWL EXECUTION ───────────────────
    console.log("\n[7] Testing single-crawl guarantee across concurrent triggers...");

    assert.strictEqual(COMPANY_CRAWLER_LOCK_KEY, "company-crawler:lock");

    // Simulate Admin + Scheduler + GH Actions + fallback all firing together.
    const triggers = [
      "run-admin",
      "run-scheduler",
      "run-gh-actions",
      "run-freshness-fallback",
      "run-worker-b",
      "run-worker-c",
    ];
    const raceResults = await Promise.all(
      triggers.map((owner) => acquireCompanyCrawlerLock(owner))
    );
    const winners = raceResults.filter((r) => r.acquired);
    assert.strictEqual(
      winners.length,
      1,
      "Exactly ONE concurrent trigger may acquire the crawl lock (single crawl guaranteed)"
    );
    const winnerOwner = winners[0].owner!;
    assert.ok(triggers.includes(winnerOwner), "Winner must be one of the contenders");

    // Losers must report the real owner (so the loser's run finalizes SKIPPED).
    for (const r of raceResults.filter((x) => !x.acquired)) {
      assert.strictEqual(r.owner, winnerOwner, "Rejected trigger must see the winning owner");
      assert.strictEqual(r.reason, "ALREADY_HELD");
    }

    // A joiner while the winner holds the lock must also lose.
    const joinWhileRunning = await acquireCompanyCrawlerLock("run-admin-second-click");
    assert.strictEqual(joinWhileRunning.acquired, false, "Second admin click must be rejected");

    await releaseCompanyCrawlerLock(winnerOwner);
    assert.strictEqual(await getCompanyCrawlerLockOwner(), null, "Winner release frees the lock");

    // Crashed-worker recovery: an expired lock is reclaimable by the next trigger.
    const crashed = await acquireCompanyCrawlerLock("run-crashed-worker");
    assert.strictEqual(crashed.acquired, true);
    __forceExpireDevCompanyCrawlerLockForTests();
    assert.strictEqual(
      await getCompanyCrawlerLockOwner(),
      null,
      "Expired lock must not be reported as held"
    );
    const recovered = await acquireCompanyCrawlerLock("run-recovery");
    assert.strictEqual(recovered.acquired, true, "Expired lock must be reclaimable");
    await releaseCompanyCrawlerLock("run-recovery");

    console.log("✅ TEST 7 PASSED: lock serializes all trigger combinations to one crawl.");

    // ── TEST 8: LIVE STATUS BLOB (issue A) ──────────────────────────────────
    console.log("\n[8] Testing compact live-status lifecycle (Redis-less dev fallback)...");
    __resetCompanyCrawlerLiveStatusForTests();
    assert.strictEqual(await getCompanyCrawlerLiveStatus(), null, "No live status before a run");

    await beginCompanyCrawlerLiveRun({
      runId: "live-run-1",
      triggeredBy: "COMPANY_CAREER_ADMIN",
      startedAt: new Date(),
      totalCompanies: 90,
    });
    let live = await getCompanyCrawlerLiveStatus();
    assert.strictEqual(live?.status, "RUNNING");
    assert.strictEqual(live?.runId, "live-run-1");
    assert.strictEqual(live?.totalCompanies, 90);
    assert.strictEqual(live?.processedCompanies, 0);

    await updateCompanyCrawlerLiveRunProgress({
      processedCompanies: 42,
      failedCompanies: 3,
      jobsFetched: 210,
    });
    live = await getCompanyCrawlerLiveStatus();
    assert.strictEqual(live?.processedCompanies, 42, "Progress merges into the RUNNING blob");
    assert.strictEqual(live?.failedCompanies, 3);
    assert.strictEqual(live?.jobsFetched, 210);
    assert.strictEqual(live?.status, "RUNNING");

    await finalizeCompanyCrawlerLiveRun({
      status: "PARTIAL_SUCCESS",
      processedCompanies: 90,
      failedCompanies: 3,
      newJobs: 17,
      updatedJobs: 5,
      companyOutcomes: {
        Acme: { outcome: "success", reconciled: true, closedJobs: 2 },
        Beta: { outcome: "failed", reconciled: false, closedJobs: 0, error: "HTTP 500" },
      },
    });
    live = await getCompanyCrawlerLiveStatus();
    assert.strictEqual(live?.status, "PARTIAL_SUCCESS");
    assert.strictEqual(live?.companyOutcomes?.Acme.closedJobs, 2);
    assert.strictEqual(live?.companyOutcomes?.Beta.reconciled, false);

    // A stray progress update after finalize must NOT resurrect RUNNING.
    await updateCompanyCrawlerLiveRunProgress({ processedCompanies: 1 });
    live = await getCompanyCrawlerLiveStatus();
    assert.strictEqual(live?.status, "PARTIAL_SUCCESS", "Terminal status is not clobbered");
    assert.strictEqual(live?.processedCompanies, 90);

    // A different process (no active run) finalizing must not clobber either.
    await finalizeCompanyCrawlerLiveRun({ status: "FAILED" });
    live = await getCompanyCrawlerLiveStatus();
    assert.strictEqual(live?.status, "PARTIAL_SUCCESS", "Foreign finalize is a no-op");

    await clearCompanyCrawlerLiveStatus();
    assert.strictEqual(await getCompanyCrawlerLiveStatus(), null, "Cleared blob reads back null");
    assert.strictEqual(COMPANY_CRAWLER_LIVE_STATUS_KEY, "company-crawler:live-status");

    console.log("✅ TEST 8 PASSED: live status is compact, monotonic and non-clobbering.");

    // ── TEST 9: PER-COMPANY RECONCILE TARGET SELECTION (issue B) ────────────
    console.log("\n[9] Testing per-company reconciliation trust gate...");
    const seenByCompany = new Map<string, Set<string>>([
      ["ReachableWithJobs", new Set(["k1", "k2"])],
      ["ReachableEmpty", new Set<string>()],
    ]);
    const outcomes = {
      ReachableWithJobs: { outcome: "success" as const },
      ReachableEmpty: { outcome: "empty" as const },
      FlakyBoard: { outcome: "failed" as const },
      BackoffBoard: { outcome: "backoff_skipped" as const },
      UnknownNoMatch: { outcome: "not_attempted" as const },
    };
    const gate = selectCompanyReconcileTargets(outcomes, seenByCompany);
    const targetNames = gate.targets.map((t) => t.company).sort();
    assert.deepStrictEqual(
      targetNames,
      ["ReachableEmpty", "ReachableWithJobs"],
      "Only verified/reachable boards are reconciliation targets"
    );
    assert.strictEqual(gate.skipped.FlakyBoard, "COMPANY_FETCH_FAILED");
    assert.strictEqual(gate.skipped.BackoffBoard, "COMPANY_IN_BACKOFF");
    assert.strictEqual(gate.skipped.UnknownNoMatch, "COMPANY_NOT_VERIFIED");
    assert.deepStrictEqual(
      Array.from(gate.targets.find((t) => t.company === "ReachableWithJobs")!.seenKeys),
      ["k1", "k2"],
      "Seen keys are carried per company"
    );
    console.log("✅ TEST 9 PASSED: failed/backoff/unverified boards are excluded, reachable ones kept.");

    // ── TEST 10: PER-COMPANY CLOSE PLANNER ──────────────────────────────────
    console.log("\n[10] Testing per-company close planning (one-fails-others-reconcile)...");
    const plan = planCompanyClosures(
      [
        { id: "j1", company: "Acme", sourceJobKey: "k1" }, // seen for Acme → keep
        { id: "j2", company: "Acme", sourceJobKey: "k2" }, // unseen for Acme → close
        { id: "j3", company: "Beta", sourceJobKey: "k1" }, // Beta empty board → close
        { id: "j4", company: "Gamma", sourceJobKey: "k9" }, // Gamma untrusted → never close
      ],
      [
        { company: "Acme", seenKeys: new Set(["k1"]) },
        { company: "Beta", seenKeys: new Set<string>() },
      ]
    );
    const closedIds = plan.toClose.map((r) => r.id).sort();
    assert.deepStrictEqual(closedIds, ["j2", "j3"], "Only unlisted jobs of trusted boards close");
    assert.strictEqual(plan.perCompany.Acme.scanned, 2);
    assert.strictEqual(plan.perCompany.Acme.closed, 1);
    assert.strictEqual(plan.perCompany.Beta.closed, 1);
    assert.strictEqual(plan.perCompany.Gamma, undefined, "Untrusted board is never planned");
    assert.strictEqual(plan.perCompany.Acme.reason, "CLOSED_UNLISTED_JOBS");

    // Per-company bucketing: a key seen for one company must NOT protect another's row.
    const collision = planCompanyClosures(
      [{ id: "x1", company: "Beta", sourceJobKey: "k1" }],
      [
        { company: "Acme", seenKeys: new Set(["k1"]) },
        { company: "Beta", seenKeys: new Set<string>() },
      ]
    );
    assert.deepStrictEqual(collision.toClose.map((r) => r.id), ["x1"], "Cross-company collisions cannot mask closes");

    // A run where every trusted board re-lists everything closes nothing.
    const noClose = planCompanyClosures(
      [{ id: "y1", company: "Acme", sourceJobKey: "k1" }],
      [{ company: "Acme", seenKeys: new Set(["k1"]) }]
    );
    assert.strictEqual(noClose.toClose.length, 0);
    assert.strictEqual(noClose.perCompany.Acme.reason, "ALL_JOBS_RELISTED");
    console.log("✅ TEST 10 PASSED: reconciliation is per-company, collision-safe, never global-skipped.");

    console.log("\n============================================================");
    console.log("ALL COMPANY CRAWLER UNIT TESTS PASSED CLEANLY! 🎉");
    console.log("============================================================");
  } catch (err: any) {
    console.error("❌ Company Crawler Test Suite Failed:", err);
    process.exit(1);
  } finally {
    if (savedRedisUrl !== undefined) process.env.REDIS_URL = savedRedisUrl;
    else delete process.env.REDIS_URL;
    try {
      await prisma.$disconnect();
    } catch {
      // No-op when DATABASE_URL is not configured (offline unit harness).
    }
  }
}

runCompanyCrawlerTests().catch((err) => {
  console.error("Fatal Test Runner Error:", err);
  process.exit(1);
});