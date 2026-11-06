import crypto from "crypto";
import { prisma } from "../prisma";
import { runSourceSync } from "../pipeline";
import {
  runBoardCrawl,
  getCareersCrawlerMode,
  type BoardCrawlOutcome,
  type CareersCrawlerMode,
  DISCOVERY_BOARD_MODE,
  LEGACY_COMPANY_MODE,
} from "./board";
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
  type CompanyCrawlerCompanyOutcome,
  type CompanyCrawlerCompanyRunInfo,
  type CompanyCrawlerRunStatus,
} from "./live-status";
import type { CrawlerRunFinalizer } from "../crawler-orchestrator/run-finalizer";

export interface CompanyCrawlerRunOptions {
  keyword: string;
  triggeredBy?: string;
  crawlerRunId?: string;
  dryRun?: boolean;
  maxBoards?: number;
  finalizer?: CrawlerRunFinalizer | null;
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
  companyPartial: number;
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
  /**
   * Companies that were reachable but returned provably-incomplete result sets
   * (e.g. SmartRecruiters mid-board pagination failure). They degrade the run
   * like failures: only companies that SUCCEED/EMPTY are fully trustworthy.
   */
  companyPartial?: number;
}): string {
  const { pipelineSuccess, companyFailed, companySuccess, companyAttempted } = input;
  const companyPartial = input.companyPartial ?? 0;
  if (!pipelineSuccess) return "FAILED";
  const degraded = companyFailed + companyPartial;
  if (degraded > 0 && companySuccess === 0 && companyAttempted > 0) return "FAILED";
  if (degraded > 0) return "PARTIAL_SUCCESS";
  return "SUCCESS";
}

/**
 * Pure mode resolution for the Company Careers crawler. DECISION of record for
 * "which crawler runs" — unit-testable without DB/Redis/network.
 */
export type CompanyCrawlExecution =
  | { mode: typeof DISCOVERY_BOARD_MODE; executor: "runBoardCrawl" }
  | { mode: typeof LEGACY_COMPANY_MODE; executor: "runSourceSync"; keyword: string };

export function resolveCompanyCrawlExecution(keyword: string): CompanyCrawlExecution {
  const mode = getCareersCrawlerMode();
  return mode === DISCOVERY_BOARD_MODE
    ? { mode, executor: "runBoardCrawl" }
    : { mode, executor: "runSourceSync", keyword };
}

/**
 * Pure run-summary mapping. Each crawler mode reports its OWN authoritative
 * scope: board mode reports board/source metrics and NEVER derives its scope
 * from the legacy 90-company registry (countEnabledCompanies). Legacy mode
 * keeps the company vocabulary. Used for CrawlerRun/live-status/result
 * telemetry below so the single mapping is regression-tested.
 */
export interface CompanyCrawlSummary {
  mode: CareersCrawlerMode;
  isBoardMode: boolean;
  attempted: number;
  success: number;
  empty: number;
  partial: number;
  failed: number;
  rateLimited: number;
  backoffSkipped: number;
  unsupported: number;
  skippedFresh: number;
  boardsDiscovered: number;
  discoveredCompanies: number;
  successfulSources: number;
  failedSources: number;
  totalSources: number;
  rawFetched: number;
  newInserted: number;
  existingUpdated: number;
  duplicateJobs: number;
  rejected: number;
  closedJobs: number;
  reconcileSkipped: number;
}

export function summarizeCompanyCrawl(res: {
  success: boolean;
  count?: number;
  error?: string | null;
  metrics?: Record<string, any>;
}, mode: CareersCrawlerMode): CompanyCrawlSummary {
  const m: Record<string, any> = res.metrics || {};
  const isBoardMode = mode === DISCOVERY_BOARD_MODE;
  const num = (k: string): number => (typeof m[k] === "number" ? m[k] : 0);

  if (isBoardMode) {
    return {
      mode,
      isBoardMode,
      attempted: num("boardsAttempted"),
      success: num("boardsSuccess"),
      empty: num("boardsEmpty"),
      partial: num("boardsPartial"),
      failed: num("boardsFailed"),
      rateLimited: num("boardsRateLimited"),
      backoffSkipped: num("boardsBackoffSkipped"),
      unsupported: num("boardsUnsupported"),
      skippedFresh: num("boardsSkippedFresh"),
      boardsDiscovered: num("discoveredBoards"),
      discoveredCompanies: num("discoveredCompanies"),
      // Board mode scope = boards attempted; never the legacy registry count.
      successfulSources: num("boardsSuccess") + num("boardsEmpty"),
      failedSources: num("boardsFailed") + num("boardsRateLimited"),
      totalSources: num("boardsAttempted"),
      rawFetched: num("rawFetched"),
      newInserted: num("newInserted"),
      existingUpdated: num("existingUpdated"),
      duplicateJobs: num("duplicatesRemoved"),
      rejected: num("rejected"),
      closedJobs: num("closedJobs"),
      reconcileSkipped: num("reconcileSkipped"),
    };
  }

  return {
    mode,
    isBoardMode: false,
    attempted: num("companyAttempted"),
    success: num("companySuccess"),
    empty: num("companyEmpty"),
    partial: num("companyPartial"),
    failed: num("companyFailed"),
    rateLimited: 0,
    backoffSkipped: num("companyBackoffSkipped"),
    unsupported: 0,
    skippedFresh: 0,
    boardsDiscovered: 0,
    discoveredCompanies: 0,
    successfulSources: num("companySuccess") + num("companyEmpty"),
    failedSources: num("companyFailed"),
    totalSources: m.totalSources ?? countEnabledCompanies(),
    rawFetched: num("rawFetched"),
    newInserted: num("newInserted"),
    existingUpdated: num("existingUpdated"),
    duplicateJobs: num("duplicatesRemoved"),
    rejected: num("rejected"),
    closedJobs: num("closedJobs"),
    reconcileSkipped: num("reconcileSkipped"),
  };
}

/**
 * Board-crawler outcomes → the legacy CompanyCrawlerCompanyOutcome vocabulary
 * used by the live-status blob (admin UI / API consumers).
 */
function mapBoardOutcomeToCompanyOutcome(outcome: BoardCrawlOutcome): CompanyCrawlerCompanyOutcome {
  switch (outcome) {
    case "FULL_SUCCESS":
      return "success";
    case "EMPTY":
      return "empty";
    case "PARTIAL":
      return "partial";
    case "FAILED":
    case "RATE_LIMITED":
      return "failed";
    default:
      // UNSUPPORTED / SKIPPED — never attempted (not a failure).
      return "not_attempted";
  }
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

  // The mode must be explicit BEFORE any acquisition. Missing/undefined flag →
  // DISCOVERY_BOARD_MODE (V2 is the default Company Careers crawler).
  const execution = resolveCompanyCrawlExecution(keyword);
  console.log(`[Company Crawler] Mode: ${execution.mode}`);

  const isDryRun = Boolean(options.dryRun);

  // Reuse an admin or orchestrator pre-created run (RUNNING) or create a fresh one.
  // Diagnostic / dry-run executions are completely side-effect-free: no DB CrawlerRun row is created or queried.
  const run =
    !isDryRun && options.crawlerRunId
      ? await prisma.crawlerRun.findUnique({ where: { id: options.crawlerRunId } })
      : null;

  const isOrchestratedRun = Boolean(
    !isDryRun &&
    run &&
    run.status === "RUNNING" &&
    (run.triggeredBy === "ORCHESTRATOR_SCHEDULED" ||
     run.triggeredBy === "ORCHESTRATOR_MANUAL" ||
     triggeredBy === "ORCHESTRATOR_SCHEDULED" ||
     triggeredBy === "ORCHESTRATOR_MANUAL")
  );

  const crawlerRun =
    isDryRun
      ? {
          id: options.crawlerRunId || crypto.randomUUID(),
          status: "RUNNING",
          triggeredBy,
          startedAt,
          totalSources: countEnabledCompanies(),
        }
      : run && run.status === "RUNNING"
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
    if (!isOrchestratedRun && !isDryRun) {
      await finalizeRun(runId, "SKIPPED", 0, {
        kickedOff: false,
        error: `Another company careers crawl (${lock.owner}) is already in progress.`,
        errorCount: 0,
      });
    }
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
  // with ONE cheap Redis GET instead of re-querying ~90 companies every poll (production only).
  if (!isDryRun) {
    await beginCompanyCrawlerLiveRun({
      runId,
      triggeredBy,
      startedAt: crawlerRun.startedAt,
      totalCompanies: countEnabledCompanies(),
      mode: execution.mode,
    });
  }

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
    console.log(`[Company Crawler] Lock acquired (owner=${runId}). Mode: ${execution.mode}`);

    // MODE DISPATCH: DISCOVERY_BOARD_MODE runs the V2 ATS/source-driven board
    // crawler; LEGACY_COMPANY_MODE runs the original company-list pipeline
    // (explicit opt-in only). The two modes are mutually exclusive — never
    // both in one run. Same lock, same CrawlerRun/live-status funnel, no new
    // scheduler or infra.
    const res =
      execution.executor === "runBoardCrawl"
        ? await runBoardCrawl({
            triggeredBy,
            dryRun: options.dryRun,
            maxBoards: options.maxBoards,
            finalizer: options.finalizer,
          })
        : await runSourceSync("careers", [execution.keyword], { finalizer: options.finalizer });

    const s = summarizeCompanyCrawl(res, execution.mode);

    // Build the run-level per-source outcomes for the live status blob
    // (board mode maps V2 outcome codes into the legacy vocabulary).
    const companyOutcomes: Record<string, CompanyCrawlerCompanyRunInfo> = {};
    const rawRunInfo = (res.metrics?.companyRunInfo ?? {}) as Record<
      string,
      { outcome?: unknown; reconciled?: boolean; closedJobs?: number; error?: string | null }
    >;
    for (const [id, info] of Object.entries(rawRunInfo)) {
      if (s.isBoardMode) {
        companyOutcomes[id] = {
          outcome: mapBoardOutcomeToCompanyOutcome(info.outcome as BoardCrawlOutcome),
          reconciled: Boolean(info.reconciled),
          closedJobs: info.closedJobs ?? 0,
          error: info.error ?? null,
        };
      } else {
        companyOutcomes[id] = info as CompanyCrawlerCompanyRunInfo;
      }
    }

    const newJobs = s.newInserted;
    const updatedJobs = s.existingUpdated;

    // SUCCESS-with-0 is a valid outcome (all boards reachable but empty);
    // only a failed pipeline or all-attempted-failed run maps to FAILED.
    const status = deriveCompanyCrawlRunStatus({
      pipelineSuccess: res.success,
      companyFailed: s.failed,
      companySuccess: s.success,
      companyAttempted: s.attempted,
      companyPartial: s.partial,
    });

    if (status === "FAILED" && !res.success) {
      errorMessage = res.error || "Pipeline sync failed";
    } else if (status === "FAILED") {
      errorMessage = `All ${s.attempted} attempted ${s.isBoardMode ? "boards" : "companies"} failed (${s.failed} failed${s.partial > 0 ? `, ${s.partial} partial` : ""}). No trustworthy jobs fetched.`;
    } else if (status === "PARTIAL_SUCCESS") {
      errorMessage = `${s.failed} of ${s.attempted} attempted ${s.isBoardMode ? "boards" : "companies"} failed to fetch.${s.partial > 0 ? ` ${s.partial} more returned incomplete boards.` : ""}`;
    }

    if (!isOrchestratedRun && !isDryRun) {
      await finalizeRun(
        runId,
        status,
        Date.now() - startTime,
        {
          kickedOff: true,
          jobsFetched: s.rawFetched || res.count || 0,
          newJobs,
          updatedJobs,
          duplicateJobs: s.duplicateJobs,
          rejectedJobs: s.rejected,
          skippedKnownJobs: res.metrics?.existingUnchanged ?? 0,
          successfulSources: s.successfulSources,
          failedSources: s.failedSources,
          totalSources: s.totalSources,
          error: errorMessage,
          errorCount: s.failedSources,
        }
      );
    }

    const scopeLabel = s.isBoardMode
      ? `boards discovered=${s.boardsDiscovered} attempted=${s.attempted} success=${s.success} empty=${s.empty} partial=${s.partial} failed=${s.failed} rate-limited=${s.rateLimited} unsupported=${s.unsupported} fresh-skipped=${s.skippedFresh}`
      : `companies success=${s.success} empty=${s.empty} failed=${s.failed} partial=${s.partial} (${s.backoffSkipped} backoff-skipped)`;
    console.log(
      `[Company Crawler] Run ${runId} finished: mode=${execution.mode} status=${status}, rawFetched=${s.rawFetched || res.count}, new=${newJobs}, updated=${updatedJobs}, ${scopeLabel}`
    );
    if (s.isBoardMode) {
      console.log(
        `[Company Crawler] Board run scope: companies discovered=${s.discoveredCompanies}, reconciled=${rawRunInfo ? Object.values(rawRunInfo).filter((i) => i.reconciled).length : 0}, closed jobs=${s.closedJobs}, reconcile-skipped=${s.reconcileSkipped}, httpRequests=${res.metrics?.httpRequests ?? 0}, retries=${res.metrics?.retries ?? 0}`
      );
    }

    // Publish the terminal live status (admin poller flips to the durable DB
    // report once the run is no longer RUNNING). Board mode overrides the
    // transient 90-company placeholders with authoritative board metrics (production only).
    if (!isDryRun) {
      await finalizeCompanyCrawlerLiveRun({
        status: status as Exclude<CompanyCrawlerRunStatus, "RUNNING">,
        mode: execution.mode,
        jobsFetched: s.rawFetched || res.count || 0,
        newJobs,
        updatedJobs,
        processedCompanies: s.attempted,
        failedCompanies: s.failedSources,
        totalCompanies: s.totalSources,
        boardsAttempted: s.attempted,
        boardsSuccess: s.success,
        boardsEmpty: s.empty,
        boardsPartial: s.partial,
        boardsFailed: s.failed + s.rateLimited,
        boardsUnsupported: s.unsupported,
        boardsSkippedFresh: s.skippedFresh,
        boardsDiscovered: s.boardsDiscovered,
        discoveredCompanies: s.discoveredCompanies,
        error: errorMessage,
        companyOutcomes,
      });
    }

    // Centralized cache invalidation for non-dry-run mutations
    if (!isDryRun && (newJobs > 0 || updatedJobs > 0 || (s.closedJobs ?? 0) > 0)) {
      try {
        const { invalidateJobsCacheAfterMutation } = await import("@/lib/jobs-cache");
        await invalidateJobsCacheAfterMutation({ careers: true });
        console.log(
          `[Company Crawler] Invalidated jobs cache (careers: true) after mutating ${newJobs} new, ${updatedJobs} updated, ${s.closedJobs ?? 0} closed`
        );
      } catch (invErr: any) {
        console.warn("[Company Crawler] Cache invalidation failed:", invErr?.message);
      }
    }

    return buildResult(
      runId,
      status,
      triggeredBy,
      s.rawFetched || res.count || 0,
      newJobs,
      updatedJobs,
      s.successfulSources,
      s.failedSources,
      s.totalSources,
      errorMessage,
      startTime,
      {
        companyFailed: s.failed + s.rateLimited,
        companySuccess: s.success,
        companyEmpty: s.empty,
        companyBackoffSkipped: s.backoffSkipped,
        companyPartial: s.partial,
      }
    );
  } catch (err: any) {
    errorMessage = err?.message || "Company careers crawl crashed";
    console.error(`[Company Crawler] Run ${runId} crashed (mode=${execution.mode}):`, errorMessage);
    if (!isOrchestratedRun && !isDryRun) {
      await finalizeRun(runId, "FAILED", Date.now() - startTime, {
        kickedOff: true,
        error: errorMessage,
        errorCount: 1,
      });
    }
    if (!isDryRun) {
      await finalizeCompanyCrawlerLiveRun({
        status: "FAILED",
        mode: execution.mode,
        processedCompanies: 0,
        failedCompanies: 1,
        error: errorMessage,
      });
    }
    return buildResult(runId, "FAILED", triggeredBy, 0, 0, 0, 0, 1, execution.mode === DISCOVERY_BOARD_MODE ? 0 : countEnabledCompanies(), errorMessage, startTime);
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
  company?: { companyFailed: number; companySuccess: number; companyEmpty: number; companyBackoffSkipped: number; companyPartial: number }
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
    companyPartial: company?.companyPartial ?? 0,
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