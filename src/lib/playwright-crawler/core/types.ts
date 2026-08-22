/**
 * Playwright Crawler — Shared Types
 *
 * This module defines the standardized interface that every Playwright provider
 * must implement, plus the configuration types used by the crawler orchestrator.
 */

/** Supported Playwright job sources. */
export type PlaywrightSource =
  | "naukri"
  | "foundit"
  | "internshala"
  | "wellfound"
  | "glassdoor";

/** Normalized job object returned by every provider. */
export interface NormalizedJob {
  title: string;
  company: string;
  location: string | null;
  description: string;
  jobUrl: string;
  source: PlaywrightSource;
  externalJobId: string | null;
  postedDate: string | null;
  employmentType: string | null;
  salary: string | null;
  remoteType: boolean;
  skills?: string[];
  /** Optional secondary URL (direct apply link vs listing page). */
  applyUrl?: string | null;
  /** Provider-specific raw metadata preserved for debugging. */
  _raw?: Record<string, unknown>;
}

/** Input parameters for a provider's fetch call. */
export interface ProviderFetchParams {
  query: string;
  location: string;
  country?: string;
  page?: number;
  maxPages?: number;
  /** Abort signal for graceful cancellation. */
  signal?: AbortSignal;
}

/** Result returned by a provider after fetching one page. */
export interface ProviderPageResult {
  jobs: NormalizedJob[];
  hasNextPage: boolean;
  totalResultsOnPage: number;
}

/** Summary statistics for a single provider run. */
export interface ProviderRunStats {
  source: PlaywrightSource;
  startedAt: Date;
  completedAt: Date | null;
  durationMs: number;
  pagesAttempted: number;
  pagesSucceeded: number;
  rawJobs: number;
  validJobs: number;
  duplicates: number;
  inserted: number;
  failed: number;
  retryCount: number;
  errorCategory: string | null;
  errorMessage: string | null;
  status: "success" | "failed" | "partial";
}

/** Configuration for a single provider. */
export interface ProviderConfig {
  source: PlaywrightSource;
  enabled: boolean;
  maxPages: number;
  concurrency: number;
  requestDelayMs: number;
  timeoutMs: number;
  maxRetries: number;
}

/** Global configuration for the Playwright crawler. */
export interface PlaywrightCrawlerConfig {
  /** Per-provider configurations. */
  providers: Record<PlaywrightSource, ProviderConfig>;
  /** Global browser launch options. */
  headless: boolean;
  /** Global timeout for browser operations (ms). */
  globalTimeoutMs: number;
  /** Default search query if none provided. */
  defaultQuery: string;
  /** Default location if none provided. */
  defaultLocation: string;
  /** Default country. */
  defaultCountry: string;
}

/** Health status of a Playwright provider. */
export type ProviderHealthStatus =
  | "HEALTHY"
  | "PARTIAL"
  | "DEGRADED"
  | "FAILED"
  | "NEVER_RUN";

/** Default configuration values. */
export const DEFAULT_PROVIDER_CONFIG: ProviderConfig = {
  source: "naukri",
  enabled: true,
  maxPages: 3,
  concurrency: 1,
  requestDelayMs: 2000,
  timeoutMs: 30000,
  maxRetries: 2,
};

export const DEFAULT_CRAWLER_CONFIG: PlaywrightCrawlerConfig = {
  providers: {
    naukri: { ...DEFAULT_PROVIDER_CONFIG, source: "naukri" },
    foundit: { ...DEFAULT_PROVIDER_CONFIG, source: "foundit" },
    internshala: { ...DEFAULT_PROVIDER_CONFIG, source: "internshala" },
    wellfound: { ...DEFAULT_PROVIDER_CONFIG, source: "wellfound" },
    glassdoor: { ...DEFAULT_PROVIDER_CONFIG, source: "glassdoor" },
  },
  headless: true,
  globalTimeoutMs: 120000,
  defaultQuery: "software engineer",
  defaultLocation: "India",
  defaultCountry: "IN",
};
