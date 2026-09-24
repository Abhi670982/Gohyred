/**
 * Company Careers Crawler V2 — board crawler constants + bounded-tunable knobs.
 *
 * Every safety bound the crawler respects is centralised here. All bounds are
 * hard-clamped regardless of what the environment provides (no unbounded
 * concurrency / retries / job ceilings / DB writes).
 */

import { ATS_REQUEST_TIMEOUT_MS } from "../../adapters/BaseAdapter";

/** Master feature flag: runs V2 source/board-driven mode INSTEAD of the legacy
 *  company-list pipeline inside runCompanyCareersCrawler.
 *
 *  V2 is the DEFAULT: Company Careers runs DISCOVERY_BOARD_MODE unless the flag
 *  explicitly opts OUT (set to "false"). This ensures a missing env var never
 *  silently falls back to the legacy 90-company pipeline. */
export const CAREERS_BOARD_CRAWLER_ENABLED = "CAREERS_BOARD_CRAWLER_ENABLED";

export const LEGACY_COMPANY_MODE = "LEGACY_COMPANY_MODE";
export const DISCOVERY_BOARD_MODE = "DISCOVERY_BOARD_MODE";

export type CareersCrawlerMode = typeof LEGACY_COMPANY_MODE | typeof DISCOVERY_BOARD_MODE;

/** Which crawler mode is active under `runCompanyCareersCrawler`. */
export function getCareersCrawlerMode(): CareersCrawlerMode {
  const raw = (process.env[CAREERS_BOARD_CRAWLER_ENABLED] ?? "").trim().toLowerCase();
  if (raw === "false" || raw === "0" || raw === "no" || raw === "off") {
    return LEGACY_COMPANY_MODE;
  }
  // Missing, "true", "1", etc. → V2 board/source-driven mode (default).
  return DISCOVERY_BOARD_MODE;
}

export function isBoardCrawlerEnabled(): boolean {
  return getCareersCrawlerMode() === DISCOVERY_BOARD_MODE;
}

/** Bounded concurrency across boards (clamped 1..10). */
export const BOARD_CRAWL_CONCURRENCY_MIN = 1;
export const BOARD_CRAWL_CONCURRENCY_MAX = 10;
export const BOARD_CRAWL_CONCURRENCY_DEFAULT = 4;
export function getBoardCrawlConcurrency(): number {
  const raw = process.env.CAREERS_BOARD_CONCURRENCY ?? String(BOARD_CRAWL_CONCURRENCY_DEFAULT);
  const val = parseInt(raw, 10);
  if (!Number.isFinite(val)) return BOARD_CRAWL_CONCURRENCY_DEFAULT;
  return Math.min(Math.max(val, BOARD_CRAWL_CONCURRENCY_MIN), BOARD_CRAWL_CONCURRENCY_MAX);
}

/** Transient retries per HTTP request inside a board fetch (clamped 0..5). */
export const BOARD_RETRY_LIMIT_MIN = 0;
export const BOARD_RETRY_LIMIT_MAX = 5;
export const BOARD_RETRY_LIMIT_DEFAULT = 2;
export function getBoardRetryLimit(): number {
  const raw = process.env.CAREERS_BOARD_RETRIES ?? String(BOARD_RETRY_LIMIT_DEFAULT);
  const val = parseInt(raw, 10);
  if (!Number.isFinite(val)) return BOARD_RETRY_LIMIT_DEFAULT;
  return Math.min(Math.max(val, BOARD_RETRY_LIMIT_MIN), BOARD_RETRY_LIMIT_MAX);
}

/** Per-request fetch timeout (reuses the shared ATS 20s budget). */
export const BOARD_FETCH_TIMEOUT_MS = ATS_REQUEST_TIMEOUT_MS;

/** Hard per-board job ceiling before a board is marked PARTIAL. */
export const BOARD_MAX_JOBS_MIN = 100;
export const BOARD_MAX_JOBS_MAX = 20_000;
export const BOARD_MAX_JOBS_DEFAULT = 2000;
export function getBoardMaxJobs(): number {
  const raw = process.env.CAREERS_BOARD_MAX_JOBS ?? String(BOARD_MAX_JOBS_DEFAULT);
  const val = parseInt(raw, 10);
  if (!Number.isFinite(val)) return BOARD_MAX_JOBS_DEFAULT;
  return Math.min(Math.max(val, BOARD_MAX_JOBS_MIN), BOARD_MAX_JOBS_MAX);
}

/** Greenhouse reference driver page size (per request). */
export const GREENHOUSE_PAGE_SIZE = 100;

/** Workday driver page size (per POST request). */
export const WORKDAY_PAGE_SIZE = 20;

/**
 * Hard per-request response-size cap (bytes). Clamped to [1MiB, 120MiB];
 * default 25MiB. Guards against a saturated board dumping an unbounded body.
 */
export const BOARD_MAX_RESPONSE_BYTES_MIN = 1024 * 1024;
export const BOARD_MAX_RESPONSE_BYTES_MAX = 120 * 1024 * 1024;
export const BOARD_MAX_RESPONSE_BYTES_DEFAULT = 25 * 1024 * 1024;
export function getBoardMaxResponseBytes(): number {
  const raw = process.env.CAREERS_BOARD_MAX_RESPONSE_BYTES ?? String(BOARD_MAX_RESPONSE_BYTES_DEFAULT);
  const val = parseInt(raw, 10);
  if (!Number.isFinite(val)) return BOARD_MAX_RESPONSE_BYTES_DEFAULT;
  return Math.min(Math.max(val, BOARD_MAX_RESPONSE_BYTES_MIN), BOARD_MAX_RESPONSE_BYTES_MAX);
}

/**
 * Hard run-wide HTTP request budget (all boards + discovery share it via the
 * run counters). Clamped to [100, 1_000_000]; default 50_000. When exhausted
 * mid-pagination a board is finished PARTIAL — the run never hammers an ATS.
 */
export const BOARD_MAX_REQUESTS_PER_RUN_MIN = 100;
export const BOARD_MAX_REQUESTS_PER_RUN_MAX = 1_000_000;
export const BOARD_MAX_REQUESTS_PER_RUN_DEFAULT = 50_000;
export function getBoardMaxRequestsPerRun(): number {
  const raw = process.env.CAREERS_BOARD_MAX_REQUESTS ?? String(BOARD_MAX_REQUESTS_PER_RUN_DEFAULT);
  const val = parseInt(raw, 10);
  if (!Number.isFinite(val)) return BOARD_MAX_REQUESTS_PER_RUN_DEFAULT;
  return Math.min(Math.max(val, BOARD_MAX_REQUESTS_PER_RUN_MIN), BOARD_MAX_REQUESTS_PER_RUN_MAX);
}

/** Max new boards a single URL-discovery pass may register (bounded upserts). */
export const BOARD_DISCOVERY_UPSERT_CAP = 500;

/** Soft row ceiling for a single board reconciliation pass (bounded IN-list). */
export const BOARD_RECONCILE_ROW_CAP = 20_000;

/** Healthy board re-crawl interval (skip a board crawled within this window). */
export const BOARD_DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** Fail backoff base (doubles with consecutiveFailures). */
export const BOARD_FAIL_BACKOFF_BASE_MS = 30 * 60 * 1000;
/** Fail backoff hard cap. */
export const BOARD_FAIL_BACKOFF_MAX_MS = 24 * 60 * 60 * 1000;
/** Partial boards re-queued sooner (still NOT failures). */
export const BOARD_PARTIAL_INTERVAL_MS = 2 * 60 * 60 * 1000;

/** Max boards selected per run (incremental, bounded). */
export const BOARD_DUE_SELECT_CAP = 200;
/** Registry scan cap (the registry is small; never unbounded). */
export const BOARD_REGISTRY_SCAN_CAP = 2000;

/** DB write batch / IN-list chunk (Postgres parameter hygiene). */
export const BOARD_WRITE_CHUNK = 1000;
/** Normalize+persist chunk per page slice. */
export const BOARD_NORMALIZE_CHUNK = 200;
/** Per-row update concurrency cap (bounded; no unbounded fan-out). */
export const BOARD_UPDATE_CONCURRENCY = 10;

/**
 * Parses a Retry-After header into milliseconds to delay. Supports:
 *   - HTTP-date (e.g. "Wed, 21 Oct 2026 07:28:00 GMT")
 *   - delay-seconds (e.g. "30")
 * Returns `fallbackMs` when the header is absent/unparseable.
 */
export function parseRetryAfterSeconds(headerValue: string | null | undefined, fallbackMs: number): number {
  const raw = (headerValue || "").trim();
  if (!raw) return fallbackMs;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.round(seconds * 1000), 5 * 60 * 1000);
  }
  const asDate = new Date(raw);
  if (!isNaN(asDate.getTime())) {
    const diff = asDate.getTime() - Date.now();
    return Math.max(0, Math.min(diff, 5 * 60 * 1000));
  }
  return fallbackMs;
}

/** Bounded backoff with jitter for a retry (attempt 0-based). */
export function boundedBackoffMs(baseMs: number, attempt: number, maxMs: number, jitter = 0.2): number {
  const exp = Math.min(baseMs * Math.pow(2, Math.max(0, attempt)), maxMs);
  const noise = exp * (jitter * (Math.random() - 0.5));
  return Math.max(0, Math.round(exp + noise));
}