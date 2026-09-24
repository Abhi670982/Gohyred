import { getRedisClient } from "../redis";

/**
 * Compact live status for the Company Careers crawler.
 *
 * WHY THIS EXISTS
 * ───────────────
 * The admin dashboard polls `GET /api/admin/company-crawler` every few seconds
 * while a crawl is running. Recomputing the full report (latest run + 10-row
 * history + ~90 per-company rows + lock owner) on every poll hammered Postgres.
 * The crawler writes a tiny JSON "live status" blob to Redis instead, so the
 * polling path can read run-level progress with ONE cheap Redis GET and only
 * fall back to the (short-cached) DB report when needed.
 *
 * The payload is intentionally small: run identity + progress counters +
 * optional per-company run outcomes. It is NOT a substitute for the durable
 * CrawlerRun / companies tables — those remain the source of truth for the
 * final report.
 *
 * When Redis is unavailable the status is kept in-process (dev parity with the
 * in-memory lock fallback in lock.ts). Production always has Redis.
 */

export const COMPANY_CRAWLER_LIVE_STATUS_KEY = "company-crawler:live-status";

/** Safety TTL so an abandoned RUNNING blob can never linger forever. */
export const COMPANY_CRAWLER_LIVE_STATUS_TTL_SECONDS = 6 * 60 * 60; // 6 hours

export type CompanyCrawlerCompanyOutcome =
  | "success"
  | "empty"
  | "partial"
  | "failed"
  | "backoff_skipped"
  | "not_attempted";

export interface CompanyCrawlerCompanyRunInfo {
  outcome: CompanyCrawlerCompanyOutcome;
  reconciled: boolean;
  closedJobs: number;
  error?: string | null;
}

export type CompanyCrawlerRunStatus =
  | "RUNNING"
  | "SUCCESS"
  | "PARTIAL_SUCCESS"
  | "FAILED"
  | "SKIPPED";

export interface CompanyCrawlerLiveStatus {
  runId: string;
  status: CompanyCrawlerRunStatus;
  triggeredBy: string;
  startedAt: string;
  updatedAt: string;
  totalCompanies: number;
  processedCompanies: number;
  failedCompanies: number;
  jobsFetched: number;
  newJobs: number;
  updatedJobs: number;
  error: string | null;
  /** Which crawler ran: DISCOVERY_BOARD_MODE (V2) or LEGACY_COMPANY_MODE. */
  mode?: "LEGACY_COMPANY_MODE" | "DISCOVERY_BOARD_MODE";
  /** Board-mode authoritative counters (absent/old values in legacy runs). */
  boardsAttempted?: number;
  boardsSuccess?: number;
  boardsEmpty?: number;
  boardsPartial?: number;
  boardsFailed?: number;
  boardsUnsupported?: number;
  boardsSkippedFresh?: number;
  boardsDiscovered?: number;
  discoveredCompanies?: number;
  /**
   * Per-company outcome for THIS run. Only present for companies the crawl
   * actually reached or deliberately skipped; cleared with the live blob.
   * Historical per-run per-company results are NOT persisted (no schema change).
   */
  companyOutcomes?: Record<string, CompanyCrawlerCompanyRunInfo>;
}

export interface CompanyCrawlerLiveRunMeta {
  runId: string;
  triggeredBy: string;
  startedAt: Date | string;
  totalCompanies: number;
  mode?: "LEGACY_COMPANY_MODE" | "DISCOVERY_BOARD_MODE";
}

export interface CompanyCrawlerLiveRunProgress {
  processedCompanies?: number;
  failedCompanies?: number;
  jobsFetched?: number;
  newJobs?: number;
  updatedJobs?: number;
  mode?: "LEGACY_COMPANY_MODE" | "DISCOVERY_BOARD_MODE";
  totalCompanies?: number;
  boardsAttempted?: number;
  boardsSuccess?: number;
  boardsEmpty?: number;
  boardsPartial?: number;
  boardsFailed?: number;
  boardsUnsupported?: number;
  boardsSkippedFresh?: number;
  boardsDiscovered?: number;
  discoveredCompanies?: number;
}

export interface CompanyCrawlerLiveRunFinalization extends CompanyCrawlerLiveRunProgress {
  status: Exclude<CompanyCrawlerRunStatus, "RUNNING">;
  error?: string | null;
  companyOutcomes?: Record<string, CompanyCrawlerCompanyRunInfo>;
}

// In-process copy: read fallback when Redis is absent/down and the writer runs
// in the same process (dev fallback executes crawls inside the Next server).
let devLiveStatus: CompanyCrawlerLiveStatus | null = null;
// Set only while THIS process is actively running a crawl. Guards against a
// losing/skipping process clobbering the winner's live status.
let activeRun: CompanyCrawlerLiveStatus | null = null;

function toIso(value: Date | string): string {
  return typeof value === "string" ? value : value.toISOString();
}

async function persistLiveStatus(state: CompanyCrawlerLiveStatus): Promise<void> {
  devLiveStatus = state;
  const redis = getRedisClient();
  if (!redis) return;
  try {
    await redis.set(
      COMPANY_CRAWLER_LIVE_STATUS_KEY,
      JSON.stringify(state),
      "EX",
      COMPANY_CRAWLER_LIVE_STATUS_TTL_SECONDS
    );
  } catch (err: any) {
    // Non-fatal: the in-process copy still serves same-process readers.
    console.warn(`[Company Crawler Live] Redis publish failed: ${err?.message}`);
  }
}

/**
 * Marks the start of a crawl owned by THIS process and publishes RUNNING.
 * Must only be called AFTER the distributed lock is acquired — a process that
 * did not win the lock must never overwrite the winner's live status.
 */
export async function beginCompanyCrawlerLiveRun(meta: CompanyCrawlerLiveRunMeta): Promise<void> {
  activeRun = {
    runId: meta.runId,
    status: "RUNNING",
    triggeredBy: meta.triggeredBy,
    startedAt: toIso(meta.startedAt),
    updatedAt: new Date().toISOString(),
    totalCompanies: meta.totalCompanies,
    processedCompanies: 0,
    failedCompanies: 0,
    jobsFetched: 0,
    newJobs: 0,
    updatedJobs: 0,
    error: null,
    ...(meta.mode ? { mode: meta.mode } : {}),
  };
  await persistLiveStatus(activeRun);
}

/**
 * Merges incremental progress into the RUNNING blob. No-op when this process
 * is not running a crawl (e.g. a direct `runSourceSync("careers")` call in a
 * script/test) so it can never clobber another process's status.
 */
export async function updateCompanyCrawlerLiveRunProgress(
  patch: CompanyCrawlerLiveRunProgress
): Promise<void> {
  if (!activeRun) return;
  activeRun = { ...activeRun, ...patch, updatedAt: new Date().toISOString() };
  await persistLiveStatus(activeRun);
}

/**
 * Publishes the terminal status and clears the in-process run marker. No-op
 * when this process never owned a run (skip/losing-lock path) — the winning
 * run's live status is left intact.
 */
export async function finalizeCompanyCrawlerLiveRun(
  patch: CompanyCrawlerLiveRunFinalization
): Promise<void> {
  if (!activeRun) return;
  const finalState: CompanyCrawlerLiveStatus = {
    ...activeRun,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  activeRun = null;
  await persistLiveStatus(finalState);
}

/**
 * Cheap read used by the polling GET route. Reads Redis first (one GET), then
 * falls back to the in-process copy (dev/no-Redis parity).
 */
export async function getCompanyCrawlerLiveStatus(): Promise<CompanyCrawlerLiveStatus | null> {
  const redis = getRedisClient();
  if (!redis) return devLiveStatus;
  try {
    const raw = await redis.get(COMPANY_CRAWLER_LIVE_STATUS_KEY);
    if (!raw) return devLiveStatus;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || typeof parsed.runId !== "string" || typeof parsed.status !== "string") {
      return devLiveStatus;
    }
    return parsed as CompanyCrawlerLiveStatus;
  } catch {
    // Redis transient failure → degrade to in-process copy instead of throwing.
    return devLiveStatus;
  }
}

/** Clears the live status (used when a stale RUNNING run is reclaimed). */
export async function clearCompanyCrawlerLiveStatus(): Promise<void> {
  activeRun = null;
  devLiveStatus = null;
  const redis = getRedisClient();
  if (!redis) return;
  try {
    await redis.del(COMPANY_CRAWLER_LIVE_STATUS_KEY);
  } catch (err: any) {
    console.warn(`[Company Crawler Live] Redis clear failed: ${err?.message}`);
  }
}

/** True while this process is actively running a crawl (used by adapters). */
export function isCompanyCrawlerLiveRunActive(): boolean {
  return activeRun !== null;
}

// ── Test-only helpers (no production effect) ──────────────────────────────
export function __resetCompanyCrawlerLiveStatusForTests(): void {
  activeRun = null;
  devLiveStatus = null;
}

export function __setDevCompanyCrawlerLiveStatusForTests(state: CompanyCrawlerLiveStatus | null): void {
  devLiveStatus = state;
}

export function __getActiveCompanyCrawlerLiveRunForTests(): CompanyCrawlerLiveStatus | null {
  return activeRun;
}
