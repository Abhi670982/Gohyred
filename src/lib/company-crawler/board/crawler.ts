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
  type PersistenceEgressStats,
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

export interface BoardCrawlOptions {
  triggeredBy?: string;
  dryRun?: boolean;
  maxBoards?: number;
  finalizer?: CrawlerRunFinalizer | null;
}

export interface CrawlOneBoardOptions {
  indexLabel?: string;
  dryRun?: boolean;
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
    identityQueries: 0,
    identityRowsReturned: 0,
    descriptionHashQueries: 0,
    descriptionCandidateCount: 0,
    descriptionHashCandidates: 0,
    descriptionHashesReturned: 0,
    descriptionsFetched: 0,
    reconciliationQueries: 0,
    reconciliationRowsReturned: 0,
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
  opts?: CrawlOneBoardOptions
): Promise<void> {
  const provider = normalizeProviderName(board.provider);
  const key = boardKey(board);
  const label = opts?.indexLabel ?? "[1/1]";
  const boardStart = Date.now();

  console.log(`[Board Crawler] ${label} Starting ${key}`);

  // No implemented driver, OR a driver whose identity is not fetchable (e.g.
  // Workday without host/tenant/siteUrl) — declared UNSUPPORTED with zero HTTP
  // cost and re-checked weekly (a future driver / filled URL activates it).
  if (!isBoardAttemptable(board)) {
    if (!opts?.dryRun) {
      await updateCareerBoardAfterRun(board.id, {
        lastAttemptedAt: now,
        nextEligibleCrawlAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        lastCrawlStatus: "UNSUPPORTED",
        consecutiveFailures: board.consecutiveFailures,
      });
    }
    metrics.boardsUnsupported++;
    metrics.companyRunInfo[key] = {
      outcome: "UNSUPPORTED",
      reconciled: false,
      closedJobs: 0,
      error: `UNSUPPORTED_PROVIDER:${provider}`,
    };
    const elapsedSec = ((Date.now() - boardStart) / 1000).toFixed(1);
    console.log(`[Board Crawler] ${label} Skipped ${key} in ${elapsedSec}s (UNSUPPORTED_PROVIDER)`);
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
    if (!opts?.dryRun) {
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
    }
    bumpMetrics(metrics, outcome);
    const elapsedSec = ((Date.now() - boardStart) / 1000).toFixed(1);
    console.error(`[Board Crawler] ${label} Failed ${key} in ${elapsedSec}s: ${errorMessage}`);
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

  const egressStats: PersistenceEgressStats = {
    identityQueries: 0,
    identityRowsReturned: 0,
    descriptionHashQueries: 0,
    descriptionCandidateCount: 0,
    descriptionHashCandidates: 0,
    descriptionHashesReturned: 0,
    descriptionsFetched: 0,
    reconciliationQueries: 0,
    reconciliationRowsReturned: 0,
  };

  // Batch diff persistence.
  const identityRows =
    writes.length > 0 ? await fetchExistingIdentityRows(writes, undefined, egressStats) : [];
  const plan = planBatchPersist(identityRows, writes);

  let created = 0;
  let updated = 0;
  let reactivated = 0;
  let persistFailed = false;
  if (!opts?.dryRun && (plan.toCreate.length > 0 || plan.toUpdate.length > 0 || plan.toRevive.length > 0)) {
    try {
      const persisted = await persistBoardPlan(board, plan);
      created = persisted.created;
      updated = persisted.updated;
      reactivated = persisted.reactivated;

    } catch (err: any) {
      persistFailed = true;
      console.error(`[Board Crawler] Persist failed for ${board.boardId}: ${err?.message}`);
    }
  } else if (opts?.dryRun) {
    console.log(
      `[Board Crawler] ${label} [DRY-RUN] Persist skipped: ` +
      `toCreate=${plan.toCreate.length}, toUpdate=${plan.toUpdate.length}, ` +
      `toRevive=${plan.toRevive.length}, unchanged=${plan.unchanged}`
    );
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
      const boardRows = await fetchBoardRowsForReconciliation(board, egressStats);
      const closeIds = planBoardClosures(boardRows, seenSourceIds);
      if (!opts?.dryRun && closeIds.length > 0) {
        closedJobs = await closeBoardRows(closeIds);
        metrics.closedJobs += closedJobs;
      } else if (opts?.dryRun && closeIds.length > 0) {
        console.log(`[Board Crawler] ${label} [DRY-RUN] Reconcile closure skipped: would close ${closeIds.length} jobs`);
      }
      reconciled = true;
    } catch (err: any) {
      console.warn(`[Board Crawler] Reconcile failed for ${board.boardId}: ${err?.message}`);
    }
  } else if (!persistFailed) {
    metrics.reconcileSkipped++;
  }

  metrics.identityQueries = (metrics.identityQueries ?? 0) + egressStats.identityQueries;
  metrics.identityRowsReturned = (metrics.identityRowsReturned ?? 0) + egressStats.identityRowsReturned;
  metrics.descriptionHashQueries = (metrics.descriptionHashQueries ?? 0) + egressStats.descriptionHashQueries;
  metrics.descriptionCandidateCount = (metrics.descriptionCandidateCount ?? 0) + egressStats.descriptionCandidateCount;
  metrics.descriptionHashCandidates = (metrics.descriptionHashCandidates ?? 0) + (egressStats.descriptionHashCandidates ?? egressStats.descriptionCandidateCount);
  metrics.descriptionHashesReturned = (metrics.descriptionHashesReturned ?? 0) + egressStats.descriptionHashesReturned;
  metrics.descriptionsFetched = (metrics.descriptionsFetched ?? 0) + egressStats.descriptionsFetched;
  metrics.reconciliationQueries = (metrics.reconciliationQueries ?? 0) + egressStats.reconciliationQueries;
  metrics.reconciliationRowsReturned = (metrics.reconciliationRowsReturned ?? 0) + egressStats.reconciliationRowsReturned;

  if (writes.length > 0) {
    console.log(
      `[Board Persist Egress] ${board.boardId}: identityQueries=${egressStats.identityQueries}, ` +
      `rowsReturned=${egressStats.identityRowsReturned}, descCandidates=${egressStats.descriptionCandidateCount}, ` +
      `descHashQueries=${egressStats.descriptionHashQueries}, descHashesReturned=${egressStats.descriptionHashesReturned}, ` +
      `descFetched=${egressStats.descriptionsFetched}, reconcileRows=${egressStats.reconciliationRowsReturned}`
    );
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

  if (!opts?.dryRun) {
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
  }

  bumpMetrics(metrics, outcome);
  metrics.companyRunInfo[key] = {
    outcome,
    reconciled,
    closedJobs,
    error: errorMessage ?? fetchResult.error ?? null,
  };

  const elapsedSec = ((Date.now() - boardStart) / 1000).toFixed(1);
  if (outcome === "FAILED" || outcome === "RATE_LIMITED") {
    console.error(`[Board Crawler] ${label} Failed ${key} in ${elapsedSec}s: ${errorMessage ?? fetchResult.error}`);
  } else {
    console.log(
      `[Board Crawler] ${label} Completed ${key} in ${elapsedSec}s ` +
      `(${outcome}, raw=${fetchResult.rawJobs.length}, new=${created}, updated=${updated}, ` +
      `unchanged=${plan.unchanged}${opts?.dryRun ? ", DRY-RUN" : ""})`
    );
  }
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



  // 1. Incremental, cheap discovery (registry maintenance — no live API hits).
  try {
    const discovery = await discoverCareerBoards({ careersUrls });
    metrics.discoveredBoards = discovery.added;
    metrics.discoveredBoardsFromUrls = careersUrls.length;
    console.log(
      `[Company Crawler] Discovered ${discovery.added} new boards (${discovery.total} total registered, ${careersUrls.length} career URLs scanned)`
    );
  } catch (err: any) {
    console.warn(`[Board Crawler] Discovery pass failed: ${err?.message}`);
  }

  // 2. Load due boards and crawl each under a bounded concurrency pool.
  const registryRows = await getCareerBoardsForCrawl(now, BOARD_REGISTRY_SCAN_CAP);
  let due = selectDueBoards(registryRows, now, BOARD_DUE_SELECT_CAP);
  if (options?.maxBoards && options.maxBoards > 0) {
    due = due.slice(0, options.maxBoards);
  }
  const concurrency = getBoardCrawlConcurrency();
  console.log(
    `[Company Crawler] Selected ${due.length} due boards (concurrency=${concurrency}${options?.dryRun ? ", DRY-RUN" : ""})`
  );

  await withConcurrentLimit(due, concurrency, async (board, index) => {
    const indexLabel = `[${index + 1}/${due.length}]`;
    try {
      await crawlOneBoard(board, now, metrics, counters, requestBudget, {
        indexLabel,
        dryRun: options?.dryRun,
      });
    } catch (err: any) {
      console.error(`[Board Crawler] ${indexLabel} Unhandled error for ${boardKey(board)}: ${err?.message}`);
    }
  });

  metrics.durationMs = Date.now() - startedAt;
  metrics.httpRequests = counters.httpRequests;
  metrics.retries = counters.retries;
  metrics.discoveredCompanies = metrics.discoveredCompanyNames.size;

  const fatal = metrics.boardsFailed + metrics.boardsRateLimited;
  const success = fatal === 0;

  console.log("============================================================");
  console.log(
    `[Company Crawler] Board crawl completed in ${(metrics.durationMs / 1000).toFixed(1)}s: ` +
    `${metrics.boardsSuccess} succeeded, ${metrics.boardsEmpty} empty, ${metrics.boardsPartial} partial, ` +
    `${metrics.boardsFailed} failed, ${metrics.boardsSkippedFresh} fresh-skipped. ` +
    `Jobs: ${metrics.rawFetched} raw, ${metrics.newInserted} new, ${metrics.existingUpdated} updated, ` +
    `${metrics.existingUnchanged} unchanged, ${metrics.closedJobs} closed.`
  );
  console.log("============================================================");

  if (!options?.dryRun) {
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
      console.warn(`[Board Crawler] FetchLog create failed: ${err?.message}`);
    }
  }

  if (options?.finalizer) {
    const mutations =
      metrics.newInserted +
      metrics.existingUpdated +
      metrics.existingReactivated +
      metrics.closedJobs;
    if (mutations > 0) {
      options.finalizer.markCareersMutated();
      options.finalizer.markReconciliationClosed(metrics.closedJobs);
    }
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