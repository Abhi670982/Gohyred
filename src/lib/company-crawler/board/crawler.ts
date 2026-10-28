/**
 * Company Careers Crawler V2 — board crawler orchestrator.
 *
 * Runs the ATS/source-driven crawl in DISCOVERY_BOARD_MODE:
 *
 *   discover → select due boards (incremental, bounded) → bounded-concurrency
 *   driver fetch (provider dispatcher, paged, retried w/ jitter + Retry-After,
 *   run-wide request budget + per-response size cap) → company-independent
 *   normalize → batch diff persist → board-scoped reconciliation (guarded on
 *   successful persist, ONLY FULL_SUCCESS / verified-EMPTY) → board meta
 *   enrichment → board health transitions.
 *
 * Returns a runSourceSync-compatible result so service.ts telemetry, lock,
 * live-status, and CrawlerRun finalization keep working unchanged.
 */

import { prisma } from "../../prisma";
import { saveCrawlerCheckpoint } from "../../crawler-checkpoint";
import { classifyCompanyError } from "../errors";
import { discoverCareerBoards } from "./discovery";
import {
  getCareerBoardsForCrawl,
  retireCareerBoard,
  updateCareerBoardAfterRun,
  updateCareerBoardMeta,
} from "./board-repo";
import {
  fetchGreenhouseBoardMeta,
} from "./greenhouse-v2";
import {
  fetchBoardJobsForProvider,
  normalizeBoardJobForProvider,
  isBoardAttemptable,
  contentSignalDateKeysFor,
  normalizeProviderName,
} from "./providers/registry";
import { deriveContentSignalFrom } from "./providers/identity";
import type { RunCounters } from "./providers/http";
import {
  persistBoardPlan,
  planBatchPersist,
  planBoardClosures,
  fetchExistingIdentityRows,
  fetchBoardRowsForReconciliation,
  closeBoardRows,
  withConcurrentLimit,
} from "./persist";
import {
  BOARD_DUE_SELECT_CAP,
  BOARD_DEFAULT_INTERVAL_MS,
  BOARD_PARTIAL_INTERVAL_MS,
  BOARD_FAIL_BACKOFF_BASE_MS,
  BOARD_FAIL_BACKOFF_MAX_MS,
  BOARD_FETCH_TIMEOUT_MS,
  BOARD_REGISTRY_SCAN_CAP,
  GREENHOUSE_PAGE_SIZE,
  getBoardCrawlConcurrency,
  getBoardMaxJobs,
  getBoardMaxRequestsPerRun,
  getBoardMaxResponseBytes,
  getBoardRetryLimit,
} from "./constants";
import type {
  BoardCrawlOutcome,
  BoardCrawlRunResult,
  BoardJobWrite,
  BoardRunMetrics,
  CareerBoardRow,
} from "./types";
import type { CrawlerRunFinalizer } from "../../crawler-orchestrator/run-finalizer";
import { createCrawlerRunFinalizer } from "../../crawler-orchestrator/run-finalizer";
import { shouldSkipMassClosure } from "../../job-reconciliation";

export interface BoardCrawlOptions {
  triggeredBy?: string;
  /**
   * Run-level finalizer from the orchestrator. When absent (standalone
   * worker/admin run) the board crawl self-finalizes exactly once at the end
   * (enrich changed jobs → refresh counts if rows closed → one cache bump).
   */
  finalizer?: CrawlerRunFinalizer | null;
}

/** Collector threaded through concurrent crawlOneBoard calls (single-threaded JS). */
interface BoardChangeCollector {
  /** Changed jobs for Startup Radar enrichment (company/location/city). */
  changed: Array<{ company: string; location: string; city: string | null; source: string }>;
}

export function emptyMetrics(): BoardRunMetrics {
  return {
    boardsAttempted: 0,
    boardsSuccess: 0,
    boardsEmpty: 0,
    boardsPartial: 0,
    boardsFailed: 0,
    boardsRateLimited: 0,
    boardsUnsupported: 0,
    boardsBackoffSkipped: 0,
    boardsSkippedFresh: 0,
    discoveredCompanies: 0,
    discoveredCompanyNames: new Set<string>(),
    rawFetched: 0,
    newInserted: 0,
    existingUpdated: 0,
    existingReactivated: 0,
    existingUnchanged: 0,
    duplicatesRemoved: 0,
    rejected: 0,
    closedJobs: 0,
    reconcileSkipped: 0,
    discoveredBoards: 0,
    discoveredBoardsFromUrls: 0,
    httpRequests: 0,
    retries: 0,
    durationMs: 0,
    companyRunInfo: {},
  };
}

export interface BoardCrawlPlanInput {
  isEnabled: boolean;
  nextEligibleCrawlAt: Date | null;
  lastSuccessfulCrawlAt: Date | null;
  consecutiveFailures: number;
}

/** Pure due-selection: enabled, due now, oldest-crawled first, bounded by cap. */
export function selectDueBoards<T extends BoardCrawlPlanInput>(
  rows: readonly T[],
  now: Date,
  cap: number = BOARD_DUE_SELECT_CAP
): T[] {
  const nowMs = now.getTime();
  return rows
    .filter((b) => b.isEnabled && (b.nextEligibleCrawlAt == null || b.nextEligibleCrawlAt.getTime() <= nowMs))
    .sort(
      (a, b) =>
        (a.lastSuccessfulCrawlAt?.getTime() ?? 0) - (b.lastSuccessfulCrawlAt?.getTime() ?? 0) ||
        a.consecutiveFailures - b.consecutiveFailures
    )
    .slice(0, cap);
}

/** Pure next-crawl scheduling. Failures back off exponentially (capped). */
export function computeNextEligibleCrawlAt(
  now: Date,
  status: BoardCrawlOutcome,
  consecutiveFailures: number,
  rand: () => number = Math.random
): Date {
  if (status === "PARTIAL") {
    return new Date(now.getTime() + BOARD_PARTIAL_INTERVAL_MS);
  }
  if (status === "FULL_SUCCESS" || status === "EMPTY") {
    const jitter = 1 + 0.2 * (rand() - 0.5); // ±10%
    return new Date(now.getTime() + Math.round(BOARD_DEFAULT_INTERVAL_MS * jitter));
  }
  const base = Math.min(
    BOARD_FAIL_BACKOFF_BASE_MS * Math.pow(2, Math.max(0, consecutiveFailures)),
    BOARD_FAIL_BACKOFF_MAX_MS
  );
  return new Date(now.getTime() + base);
}

function outcomeFromFetch(
  fetchResult: { rawJobs: unknown[]; partial: boolean } | null,
  error: unknown
): { outcome: BoardCrawlOutcome; errorMessage: string | null } {
  if (fetchResult === null) {
    if (classifyCompanyError(error) === "RATE_LIMIT") {
      return { outcome: "RATE_LIMITED", errorMessage: error instanceof Error ? error.message : "Rate limited" };
    }
    return { outcome: "FAILED", errorMessage: error instanceof Error ? error.message : "Fetch failed" };
  }
  if (fetchResult.rawJobs.length > 0) {
    return {
      outcome: fetchResult.partial ? "PARTIAL" : "FULL_SUCCESS",
      errorMessage: fetchResult.partial ? "PARTIAL_BOARD_FETCH" : null,
    };
  }
  // zero jobs fetched & pagination completed ⇒ provably EMPTY
  return { outcome: "EMPTY", errorMessage: null };
}

/**
 * "Board identity does not exist" error family — a 404/410 from the provider
 * means the seeded/registered boardId will never resolve again (renamed,
 * deactivated, or never public). Every other failure class is transient and
 * keeps the bounded retry/backoff path.
 */
export function isPermanentBoardNotFoundErrorMessage(
  message: string | null | undefined
): boolean {
  return typeof message === "string" && /^HTTP (404|410)$/.test(message.trim());
}

/**
 * Auto-retire decision for permanently invalid boards. Uses the PRE-increment
 * consecutive failure count: the first permanent 404 stays on backoff (guards
 * against one-off provider glitches/renames); a second consecutive 404
 * retires the board so it stops being attempted forever.
 */
export function shouldRetireBoard(
  outcome: BoardCrawlOutcome,
  errorMessage: string | null | undefined,
  consecutiveFailuresBeforeRun: number,
  threshold = 2
): boolean {
  if (outcome !== "FAILED") return false;
  if (!isPermanentBoardNotFoundErrorMessage(errorMessage)) return false;
  return consecutiveFailuresBeforeRun + 1 >= threshold;
}

function bumpMetrics(metrics: BoardRunMetrics, outcome: BoardCrawlOutcome): void {
  if (outcome === "FULL_SUCCESS") metrics.boardsSuccess++;
  else if (outcome === "EMPTY") metrics.boardsEmpty++;
  else if (outcome === "PARTIAL") metrics.boardsPartial++;
  else if (outcome === "FAILED") metrics.boardsFailed++;
  else if (outcome === "RATE_LIMITED") metrics.boardsRateLimited++;
  else if (outcome === "UNSUPPORTED") metrics.boardsUnsupported++;
}

function boardKey(board: CareerBoardRow): string {
  return `${board.provider}/${board.boardId}`;
}

export async function crawlOneBoard(
  board: CareerBoardRow,
  now: Date,
  metrics: BoardRunMetrics,
  counters: RunCounters,
  requestBudget: number,
  collector: BoardChangeCollector
): Promise<void> {
  const provider = normalizeProviderName(board.provider);
  const key = boardKey(board);

  // No implemented driver, OR a driver whose identity is not fetchable (e.g.
  // Workday without host/tenant/siteUrl) — declared UNSUPPORTED with zero HTTP
  // cost and re-checked weekly (a future driver / filled URL activates it).
  if (!isBoardAttemptable(board)) {
    await updateCareerBoardAfterRun(board.id, {
      lastAttemptedAt: now,
      nextEligibleCrawlAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      lastCrawlStatus: "UNSUPPORTED",
      consecutiveFailures: board.consecutiveFailures,
    });
    metrics.boardsUnsupported++;
    metrics.companyRunInfo[key] = {
      outcome: "UNSUPPORTED",
      reconciled: false,
      closedJobs: 0,
      error: `UNSUPPORTED_PROVIDER:${provider}`,
    };
    return;
  }

  metrics.boardsAttempted++;

  const ctx = {
    maxJobs: getBoardMaxJobs(),
    pageSize: GREENHOUSE_PAGE_SIZE,
    timeoutMs: BOARD_FETCH_TIMEOUT_MS,
    maxResponseBytes: getBoardMaxResponseBytes(),
    retries: getBoardRetryLimit(),
    counters,
    maxRequests: requestBudget,
  };

  let fetchResult: Awaited<ReturnType<typeof fetchBoardJobsForProvider>> | null = null;
  let fetchError: unknown = null;
  try {
    fetchResult = await fetchBoardJobsForProvider(board, ctx);
  } catch (err) {
    fetchError = err;
  }

  const { outcome, errorMessage } = outcomeFromFetch(fetchResult, fetchError);
  if (fetchResult === null) {
    await updateCareerBoardAfterRun(board.id, {
      lastAttemptedAt: now,
      nextEligibleCrawlAt: computeNextEligibleCrawlAt(now, outcome, board.consecutiveFailures),
      lastCrawlStatus: outcome,
      lastError: errorMessage,
      consecutiveFailures: board.consecutiveFailures + 1,
    });
    if (shouldRetireBoard(outcome, errorMessage, board.consecutiveFailures)) {
      await retireCareerBoard(board.id, errorMessage);
      console.error(`[Board Crawler] Retired ${key} — permanently invalid board (${errorMessage}); disabled.`);
    }
    bumpMetrics(metrics, outcome);
    if (outcome === "FAILED" || outcome === "RATE_LIMITED") {
      console.error(`[Board Crawler] Fetch failed for ${key} (${board.boardUrl ?? "no boardUrl"}): ${errorMessage}`);
    }
    metrics.companyRunInfo[key] = { outcome, reconciled: false, closedJobs: 0, error: errorMessage };
    return;
  }

  const rawJobs = fetchResult.rawJobs;
  metrics.rawFetched += rawJobs.length;

  // Normalize in a bounded pass; in-crawl dedupe by dedupeHash.
  const writes: BoardJobWrite[] = [];
  const seenHashes = new Set<string>();
  for (const job of rawJobs) {
    try {
      const write = normalizeBoardJobForProvider(provider, job, board);
      if (!write) {
        metrics.rejected++;
        continue;
      }
      if (seenHashes.has(write.dedupeHash)) {
        metrics.duplicatesRemoved++;
        continue;
      }
      seenHashes.add(write.dedupeHash);
      writes.push(write);
      if (write.company) metrics.discoveredCompanyNames.add(write.company);
    } catch (err: any) {
      metrics.rejected++;
      console.warn(`[Board Crawler] Normalize failed for ${board.boardId}: ${err?.message}`);
    }
  }

  const jobCount = writes.length;
  const contentSignal = deriveContentSignalFrom(
    rawJobs as Array<Record<string, unknown>>,
    contentSignalDateKeysFor(provider)
  );

  // Batch diff persistence.
  const identityRows = writes.length > 0 ? await fetchExistingIdentityRows(writes) : [];
  const plan = planBatchPersist(identityRows, writes);

  let created = 0;
  let updated = 0;
  let reactivated = 0;
  let persistFailed = false;
  if (plan.toCreate.length > 0 || plan.toUpdate.length > 0 || plan.toRevive.length > 0) {
    try {
      const persisted = await persistBoardPlan(board, plan);
      created = persisted.created;
      updated = persisted.updated;
      reactivated = persisted.reactivated;
      for (const w of persisted.changed) {
        collector.changed.push({
          company: w.company,
          location: w.location || "Remote",
          city: w.city ?? null,
          source: "careers",
        });
      }
    } catch (err: any) {
      persistFailed = true;
      console.error(`[Board Crawler] Persist failed for ${board.boardId}: ${err?.message}`);
    }
  }
  metrics.newInserted += created;
  metrics.existingUpdated += updated;
  metrics.existingReactivated += reactivated;
  metrics.existingUnchanged += plan.unchanged;

  // Board-scoped reconciliation — ONLY on verifiable completeness AND a
  // successful persist (a rollback path with stale rows could otherwise get
  // over-closed on a later consolidated run).
  let closedJobs = 0;
  let reconciled = false;
  if (!persistFailed && (outcome === "FULL_SUCCESS" || outcome === "EMPTY")) {
    try {
      const seenSourceIds = new Set<string>();
      if (outcome === "FULL_SUCCESS") {
        // Source ids come from the SAME normalized writes persisted above, so
        // the closure set is provider-agnostic and never exceeds real jobs.
        for (const w of writes) seenSourceIds.add(w.sourceId);
      }
      const boardRows = await fetchBoardRowsForReconciliation(board);
      const closeIds = planBoardClosures(boardRows, seenSourceIds);
      const activeCandidates = boardRows.filter((r) => r.isActive).length;
      if (closeIds.length > 0 && shouldSkipMassClosure(activeCandidates, closeIds.length)) {
        // A FULL_SUCCESS/EMPTY outcome that would close ~all active rows of a
        // meaningful board is far more likely a fetch/diff failure than real
        // turnover — skip the closure, re-verify next run instead.
        console.warn(
          `[Board Crawler] ${board.boardId}: SKIPPED mass closure (${closeIds.length}/${activeCandidates} active rows).`
        );
        metrics.reconcileSkipped++;
      } else if (closeIds.length > 0) {
        closedJobs = await closeBoardRows(closeIds);
        metrics.closedJobs += closedJobs;
      }
      reconciled = true;
    } catch (err: any) {
      console.warn(`[Board Crawler] Reconcile failed for ${board.boardId}: ${err?.message}`);
    }
  } else if (!persistFailed) {
    metrics.reconcileSkipped++;
  }

  // Fresh-skip accounting: FULL_SUCCESS with identical content AND no writes/closes.
  const nothingChanged =
    created === 0 &&
    updated === 0 &&
    reactivated === 0 &&
    closedJobs === 0 &&
    plan.unchanged === writes.length &&
    jobCount === board.lastJobCount &&
    contentSignal === board.lastContentSignal;
  if (outcome === "FULL_SUCCESS" && nothingChanged) {
    metrics.boardsSkippedFresh++;
  }

  const lastSuccessful = outcome === "FULL_SUCCESS" || outcome === "EMPTY" ? now : undefined;
  await updateCareerBoardAfterRun(board.id, {
    lastAttemptedAt: now,
    ...(lastSuccessful ? { lastSuccessfulCrawlAt: lastSuccessful } : {}),
    lastJobCount: jobCount,
    lastContentSignal: contentSignal,
    nextEligibleCrawlAt: computeNextEligibleCrawlAt(now, outcome, board.consecutiveFailures),
    lastCrawlStatus: outcome,
    lastError: errorMessage ?? fetchResult.error ?? null,
    consecutiveFailures:
      outcome === "FULL_SUCCESS" || outcome === "EMPTY" ? 0 : board.consecutiveFailures + 1,
  });

  // Board meta enrichment — best-effort company fallback from the provider's
  // public board metadata (Greenhouse only today). Never required, never fatal.
  if (provider === "greenhouse") {
    try {
      const meta = await fetchGreenhouseBoardMeta(board.boardId);
      const name = meta?.name?.trim();
      if (name && !board.companyName?.trim()) {
        await updateCareerBoardMeta(board.id, { companyName: name });
      }
    } catch (err: any) {
      console.warn(`[Board Crawler] Meta enrichment failed for ${board.boardId}: ${err?.message}`);
    }
  }

  bumpMetrics(metrics, outcome);
  metrics.companyRunInfo[key] = {
    outcome,
    reconciled,
    closedJobs,
    error: errorMessage ?? fetchResult.error ?? null,
  };
}

/**
 * Main V2 board crawl. Called from runCompanyCareersCrawler when
 * DISCOVERY_BOARD_MODE is active. Uses the SAME lock/run/live-status funnel;
 * no new scheduler, queue, cron, or infra.
 */
export async function runBoardCrawl(options?: BoardCrawlOptions): Promise<BoardCrawlRunResult> {
  const startedAt = Date.now();
  const now = new Date();
  const metrics = emptyMetrics();
  const counters: RunCounters = { httpRequests: 0, retries: 0 };
  const requestBudget = getBoardMaxRequestsPerRun();
  const careersUrls = await collectCareersUrlsForDiscovery();

  // Run-level finalization: when the orchestrator supplies a finalizer, report
  // mutations into it (it owns enrichment/counts/cache for the WHOLE run).
  // Standalone runs own a private finalizer and finalize before returning.
  const finalizer = options?.finalizer ?? createCrawlerRunFinalizer();
  const ownsFinalizer = !options?.finalizer;
  if (ownsFinalizer) await finalizer.begin();
  const collector: BoardChangeCollector = { changed: [] };

  // 1. Incremental, cheap discovery (registry maintenance — no live API hits).
  try {
    const discovery = await discoverCareerBoards({ careersUrls });
    metrics.discoveredBoards = discovery.added;
    metrics.discoveredBoardsFromUrls = careersUrls.length;
  } catch (err: any) {
    console.warn(`[Board Crawler] Discovery pass failed: ${err?.message}`);
  }

  // 2. Load due boards and crawl each under a bounded concurrency pool.
  const registryRows = await getCareerBoardsForCrawl(now, BOARD_REGISTRY_SCAN_CAP);
  const due = selectDueBoards(registryRows, now, BOARD_DUE_SELECT_CAP);

  await withConcurrentLimit(due, getBoardCrawlConcurrency(), async (board) => {
    try {
      await crawlOneBoard(board, now, metrics, counters, requestBudget, collector);
    } catch (err: any) {
      console.error(`[Board Crawler] Unhandled error for ${boardKey(board)}: ${err?.message}`);
    }
  });

  metrics.durationMs = Date.now() - startedAt;
  metrics.httpRequests = counters.httpRequests;
  metrics.retries = counters.retries;
  metrics.discoveredCompanies = metrics.discoveredCompanyNames.size;

  const fatal = metrics.boardsFailed + metrics.boardsRateLimited;
  const success = fatal === 0;

  // Persist a checkpoint + FetchLog (same infra as the legacy pipeline).
  try {
    await saveCrawlerCheckpoint("careers", {
      source: "careers",
      lastSuccessfulCrawlAt: now,
      lastAttemptedCrawlAt: now,
      lastRunStatus: success ? "SUCCESS" : "FAILED",
      lastError: fatal > 0 ? `${fatal} board(s) failed` : null,
      lastErrorCategory: null,
      jobsDiscovered: metrics.rawFetched,
      jobsNew: metrics.newInserted,
      jobsUpdated: metrics.existingUpdated,
      jobsSkippedKnown: metrics.existingUnchanged,
      duplicatesSkipped: metrics.duplicatesRemoved,
      jobsClosed: metrics.closedJobs,
      jobsFailed: metrics.rejected,
      providerRequests: metrics.httpRequests,
      lastRunDurationMs: metrics.durationMs,
    });
  } catch (err: any) {
    console.warn(`[Board Crawler] Checkpoint save failed: ${err?.message}`);
  }

  try {
    await prisma.fetchLog.create({
      data: {
        source: "careers",
        status: "success",
        jobsFetched: metrics.rawFetched,
        errorMsg: fatal > 0 ? `${fatal} board(s) failed` : null,
      },
    });
  } catch (err: any) {
    console.warn(`[Board Crawler] FetchLog write failed: ${err?.message}`);
  }

  // Report run-level mutations. When a finalizer is supplied, it performs the
  // single enrichment/counts/cache pass at end-of-run for the whole crawl; a
  // standalone board run finalizes HERE (enrich changed → counts if closed →
  // one cache invalidation), replacing the previous zero invalidation.
  const mutations =
    metrics.newInserted +
    metrics.existingUpdated +
    metrics.existingReactivated +
    metrics.closedJobs;
  if (mutations > 0) {
    finalizer.markCareersMutated();
    finalizer.markChangedJobs(
      collector.changed.map((j) => ({ ...j, title: null, id: null, source: "careers" }))
    );
    finalizer.markReconciliationClosed(metrics.closedJobs);
  }
  if (ownsFinalizer) {
    await finalizer.finalize();
  }
  return {
    success,
    count: metrics.rawFetched,
    metrics,
    error: fatal > 0 ? `${metrics.boardsFailed} failed, ${metrics.boardsRateLimited} rate-limited` : null,
  };
}

/** URLs for priority-3 CAREERS_URL discovery (existing Gohyred career pages). */
async function collectCareersUrlsForDiscovery(): Promise<string[]> {
  try {
    const rows = await prisma.careerBoard.findMany({
      where: { boardUrl: { not: null } },
      select: { boardUrl: true },
      take: 5000,
    });
    return rows.map((r) => r.boardUrl).filter((u): u is string => Boolean(u));
  } catch (err: any) {
    console.warn(`[Board Crawler] Careers-URL discovery collection failed: ${err?.message}`);
    return [];
  }
}