import { prisma } from "../prisma";
import { runSourceSync } from "../pipeline";
import { companies } from "../jobs/companySearchUrls";
import {
  acquireCompanyCrawlerLock,
  extendCompanyCrawlerLock,
  releaseCompanyCrawlerLock,
} from "./lock";
import {
  COMPANY_CAREER_TRIGGER_SCHEDULED,
  COMPANY_CAREER_STALE_THRESHOLD_MS,
  COMPANY_CAREER_TRIGGERS,
} from "./constants";
import { getCompanyCrawlerLockOwner } from "./lock";
import {
  beginCompanyCrawlerLiveRun,
  finalizeCompanyCrawlerLiveRun,
  clearCompanyCrawlerLiveStatus,
  type CompanyCrawlerCompanyRunInfo,
  type CompanyCrawlerRunStatus,
} from "./live-status";

export interface CompanyCrawlerRunOptions {
  keyword: string;
  triggeredBy?: string;
  crawlerRunId?: string;
}

export interface CompanyCrawlerRunResult {
  runId: string;
  status: string;
  triggeredBy: string;
  jobsFetched: number;
  newJobs: number;
  updatedJobs: number;
  successfulSources: number;
  failedSources: number;
  totalSources: number;
  error: string | null;
  companyFailed: number;
  companySuccess: number;
  companyEmpty: number;
  companyBackoffSkipped: number;
  durationMs: number;
}

/**
 * Pure status decision for a Company Careers run. Deterministic and unit-tested.
 *
 *  - pipeline failure                    → FAILED
 *  - every attempted company failed      → FAILED (nothing trustworthy)
 *  - some companies failed, some ok      → PARTIAL_SUCCESS
 *  - all reached (even if all boards 0)  → SUCCESS (SUCCESS-with-0 is valid)
 */
export function deriveCompanyCrawlRunStatus(input: {
  pipelineSuccess: boolean;
  companyFailed: number;
  companySuccess: number;
  companyAttempted: number;
}): string {
  const { pipelineSuccess, companyFailed, companySuccess, companyAttempted } = input;
  if (!pipelineSuccess) return "FAILED";
  if (companyFailed > 0 && companySuccess === 0 && companyAttempted > 0) return "FAILED";
  if (companyFailed > 0) return "PARTIAL_SUCCESS";
  return "SUCCESS";
}

/**
 * The SINGLE crawl entry point for the Company Careers crawler. Both the 8-hour
 * BullMQ scheduler/GH Actions cron AND the admin-triggered button flow through
 * here (see queue.ts executeBackgroundCrawl). It:
 *   1. Creates/reuses a CrawlerRun row.
 *   2. Acquires the distributed lock (Redis + dev in-proc fallback) — guards
 *      "one companies crawl at a time" across processes.
 *   3. Executes the existing, battle-tested pipeline sync for careers
 *      (same acquisition/persist/reconcile/checkpoint path used today).
 *   4. Persists run-level telemetry onto the reusable CrawlerRun row.
 *   5. Releases the lock.
 *
 * Per-company telemetry persists to the existing `companies` table via
 * recordCompanyCrawlSuccess/Failure inside CareersAdapter (no migration).
 */
export async function runCompanyCareersCrawler(
  options: CompanyCrawlerRunOptions
): Promise<CompanyCrawlerRunResult> {
  const triggeredBy = options.triggeredBy || COMPANY_CAREER_TRIGGER_SCHEDULED;
  const keyword = options.keyword?.trim() || "software engineer";
  const startedAt = new Date();
  const startTime = Date.now();

  // Reuse an admin pre-created run (RUNNING) or create a fresh one.
  const run =
    options.crawlerRunId
      ? await prisma.crawlerRun.findUnique({ where: { id: options.crawlerRunId } })
      : null;

  const crawlerRun =
    run && run.status === "RUNNING"
      ? run
      : await prisma.crawlerRun.create({
          data: {
            status: "RUNNING",
            triggeredBy,
            startedAt: run?.startedAt ?? startedAt,
            totalSources: countEnabledCompanies(),
          },
        });

  const runId = crawlerRun.id;
  console.log(`[Company Crawler] Inspecting lock before crawl (run ${runId}, triggeredBy=${triggeredBy})`);

  const lock = await acquireCompanyCrawlerLock(runId);

  if (!lock.acquired) {
    console.log(
      `[Company Crawler] Lock held by "${lock.owner}" — skipping run ${runId} (single-crawl-at-a-time).`
    );
    await finalizeRun(runId, "SKIPPED", 0, {
      kickedOff: false,
      error: `Another company careers crawl (${lock.owner}) is already in progress.`,
      errorCount: 0,
    });
    return buildResult(
      runId,
      "SKIPPED",
      triggeredBy,
      0,
      0,
      0,
      0,
      0,
      countEnabledCompanies(),
      `Another company careers crawl (${lock.owner}) is already in progress.`,
      startTime
    );
  }

  // Publish compact RUNNING live status so the admin poller can read progress
  // with ONE cheap Redis GET instead of re-querying ~90 companies every poll.
  await beginCompanyCrawlerLiveRun({
    runId,
    triggeredBy,
    startedAt: crawlerRun.startedAt,
    totalCompanies: countEnabledCompanies(),
  });

  // Heartbeat the lock while a long crawl is in flight so a healthy run is
  // never reclaimed as stale. Cleared on completion/failure.
  const heartbeat = setInterval(async () => {
    try {
      await extendCompanyCrawlerLock(runId);
    } catch {
      // best-effort; TTL is only extended when the lock is still owned by us.
    }
  }, 5 * 60 * 1000);

  let errorMessage: string | null = null;
  try {
    console.log(`[Company Crawler] Lock acquired (owner=${runId}). Starting shared pipeline sync...`);

    // NOTE: Same underlying crawl used by the scheduled cron today. Reconcile
    // is internally gated in pipeline.ts on failed companies so that a failed
    // fetch never deactivates jobs that the source merely failed to list.
    const res = await runSourceSync("careers", [keyword]);

    const m = res.metrics || {};
    const companyFailed = m.companyFailed ?? 0;
    const companySuccess = m.companySuccess ?? 0;
    const companyEmpty = m.companyEmpty ?? 0;
    const companyAttempted = (m.companyAttempted ?? 0) as number;
    const companyBackoff = m.companyBackoffSkipped ?? 0;

    const successfulSources = companySuccess + companyEmpty;
    const failedSources = companyFailed;
    const totalSources = countEnabledCompanies();
    const newJobs = m.newInserted ?? 0;
    const updatedJobs = m.existingUpdated ?? 0;

    // SUCCESS-with-0 is a valid outcome (all boards reachable but empty);
    // only a failed pipeline or all-attempted-failed run maps to FAILED.
    const status = deriveCompanyCrawlRunStatus({
      pipelineSuccess: res.success,
      companyFailed,
      companySuccess,
      companyAttempted,
    });

    if (status === "FAILED" && !res.success) {
      errorMessage = res.error || "Pipeline sync failed";
    } else if (status === "FAILED") {
      errorMessage = `All ${companyAttempted} attempted companies failed (${companyFailed} failed). No trustworthy jobs fetched.`;
    } else if (status === "PARTIAL_SUCCESS") {
      errorMessage = `${companyFailed} of ${companyAttempted} attempted companies failed to fetch.`;
    }

    await finalizeRun(
      runId,
      status,
      Date.now() - startTime,
      {
        kickedOff: true,
        jobsFetched: m.rawFetched ?? res.count ?? 0,
        newJobs,
        updatedJobs,
        duplicateJobs: m.duplicatesRemoved ?? 0,
        rejectedJobs: m.rejected ?? 0,
        skippedKnownJobs: m.existingUnchanged ?? 0,
        successfulSources,
        failedSources,
        totalSources,
        error: errorMessage,
        errorCount: failedSources,
      }
    );

    console.log(
      `[Company Crawler] Run ${runId} finished: status=${status}, rawFetched=${m.rawFetched ?? res.count}, new=${newJobs}, updated=${updatedJobs}, companies success=${successfulSources} failed=${failedSources} (${companyBackoff} backoff-skipped)`
    );

    // Publish the terminal live status (admin poller flips to the durable DB
    // report once the run is no longer RUNNING).
    await finalizeCompanyCrawlerLiveRun({
      status: status as Exclude<CompanyCrawlerRunStatus, "RUNNING">,
      jobsFetched: m.rawFetched ?? res.count ?? 0,
      newJobs,
      updatedJobs,
      processedCompanies: companyAttempted,
      failedCompanies: companyFailed,
      error: errorMessage,
      companyOutcomes: (m.companyRunInfo ?? {}) as Record<string, CompanyCrawlerCompanyRunInfo>,
    });

    return buildResult(
      runId,
      status,
      triggeredBy,
      m.rawFetched ?? res.count ?? 0,
      newJobs,
      updatedJobs,
      successfulSources,
      failedSources,
      totalSources,
      errorMessage,
      startTime,
      {
        companyFailed,
        companySuccess,
        companyEmpty,
        companyBackoffSkipped: companyBackoff,
      }
    );
  } catch (err: any) {
    errorMessage = err?.message || "Company careers crawl crashed";
    console.error(`[Company Crawler] Run ${runId} crashed:`, errorMessage);
    await finalizeRun(runId, "FAILED", Date.now() - startTime, {
      kickedOff: true,
      error: errorMessage,
      errorCount: 1,
    });
    await finalizeCompanyCrawlerLiveRun({
      status: "FAILED",
      processedCompanies: 0,
      failedCompanies: 1,
      error: errorMessage,
    });
    return buildResult(runId, "FAILED", triggeredBy, 0, 0, 0, 0, 1, countEnabledCompanies(), errorMessage, startTime);
  } finally {
    clearInterval(heartbeat);
    await releaseCompanyCrawlerLock(runId);
  }
}

export function countEnabledCompanies(): number {
  return companies.filter((c) => c.enabled !== false).length;
}

interface FinalizeInput {
  kickedOff: boolean;
  jobsFetched?: number;
  newJobs?: number;
  updatedJobs?: number;
  duplicateJobs?: number;
  rejectedJobs?: number;
  skippedKnownJobs?: number;
  successfulSources?: number;
  failedSources?: number;
  totalSources?: number;
  error?: string | null;
  errorCount?: number;
}

async function finalizeRun(runId: string, status: string, durationMs: number, input: FinalizeInput): Promise<void> {
  try {
    await prisma.crawlerRun.update({
      where: { id: runId },
      data: {
        status,
        finishedAt: new Date(),
        durationMs: Math.max(0, durationMs),
        totalSources: input.totalSources ?? countEnabledCompanies(),
        successfulSources: input.successfulSources ?? 0,
        failedSources: input.failedSources ?? 0,
        jobsFetched: input.jobsFetched ?? 0,
        newJobs: input.newJobs ?? 0,
        updatedJobs: input.updatedJobs ?? 0,
        duplicateJobs: input.duplicateJobs ?? 0,
        rejectedJobs: input.rejectedJobs ?? 0,
        skippedKnownJobs: input.skippedKnownJobs ?? 0,
        errorCount: input.errorCount ?? 0,
      },
    });
  } catch (err: any) {
    console.warn(`[Company Crawler] Failed persisting run telemetry for ${runId}:`, err?.message);
  }
}

function buildResult(
  runId: string,
  status: string,
  triggeredBy: string,
  jobsFetched: number,
  newJobs: number,
  updatedJobs: number,
  successfulSources: number,
  failedSources: number,
  totalSources: number,
  error: string | null,
  startTime: number,
  company?: { companyFailed: number; companySuccess: number; companyEmpty: number; companyBackoffSkipped: number }
): CompanyCrawlerRunResult {
  return {
    runId,
    status,
    triggeredBy,
    jobsFetched,
    newJobs,
    updatedJobs,
    successfulSources,
    failedSources,
    totalSources,
    error,
    companyFailed: company?.companyFailed ?? 0,
    companySuccess: company?.companySuccess ?? 0,
    companyEmpty: company?.companyEmpty ?? 0,
    companyBackoffSkipped: company?.companyBackoffSkipped ?? 0,
    durationMs: Date.now() - startTime,
  };
}

/**
 * Reclaims Company Careers runs that were left RUNNING by a crashed worker.
 * Only reclaims when the distributed lock is NOT currently held, so a genuinely
 * healthy long-running crawl (heartbeating its lock) is never killed. Mirrors
 * the stale-lock recovery used by the portal crawler-stats route.
 */
export async function reclaimStaleCompanyCrawlerRuns(): Promise<number> {
  const lockOwner = await getCompanyCrawlerLockOwner();
  if (lockOwner) {
    return 0; // An active crawl owns the lock — never reclaim.
  }
  try {
    const staleCutoff = new Date(Date.now() - COMPANY_CAREER_STALE_THRESHOLD_MS);
    const staleRuns = await prisma.crawlerRun.findMany({
      where: {
        status: "RUNNING",
        startedAt: { lt: staleCutoff },
        triggeredBy: { in: COMPANY_CAREER_TRIGGERS },
      },
      select: { id: true },
    });
    if (staleRuns.length === 0) return 0;

    const ids = staleRuns.map((r) => r.id);
    await prisma.crawlerRun.updateMany({
      where: { id: { in: ids } },
      data: { status: "FAILED", finishedAt: new Date() },
    });
    console.log(`[Company Crawler] Reclaimed ${ids.length} stale RUNNING careers runs.`);
    // The lock is free and the owning run is dead — drop the live blob too so
    // the dashboard is not stuck on a phantom RUNNING status for up to 6h.
    await clearCompanyCrawlerLiveStatus();
    return ids.length;
  } catch (err: any) {
    console.warn("[Company Crawler] Stale reclaim failed:", err?.message);
    return 0;
  }
}