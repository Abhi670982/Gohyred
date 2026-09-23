import { NormalizedJob, AdapterSource } from "../types/normalizedJob";

export interface BaseAdapterOptions {
  keyword?: string;
  location?: string;
}

export interface WorkdayAdapterOptions extends BaseAdapterOptions {
  host: string;
  tenant: string;
  siteId: string;
  companyName: string;
}

export interface SlugAdapterOptions extends BaseAdapterOptions {
  slug: string;
  companyName: string;
}

export type GreenhouseAdapterOptions = SlugAdapterOptions;
export type LeverAdapterOptions = SlugAdapterOptions;
export type AshbyAdapterOptions = SlugAdapterOptions;
export type SmartRecruitersAdapterOptions = SlugAdapterOptions;
export type RecruiteeAdapterOptions = SlugAdapterOptions;
export type WorkableAdapterOptions = SlugAdapterOptions;
export type BreezyAdapterOptions = SlugAdapterOptions;

/**
 * Shared request timeout for ATS board fetches. 5s was too aggressive for
 * slow-but-alive boards and forced them into the FAILED bucket ("timed out"
 * would retry via fetchWithTransientRetry, but a single slow page could not).
 * 20s keeps single-company stalls bounded without flapping health.
 */
export const ATS_REQUEST_TIMEOUT_MS = 20_000;

export interface AdapterHealthMetrics {
  requestDurationMs: number;
  jobsFetched: number;
  jobsNormalized: number;
  jobsDiscarded: number;
  lastSuccessfulFetchAt?: Date;
  lastErrorMessage?: string;
  /**
   * True when the provider was REACHABLE but returned an incomplete result set
   * (e.g. SmartRecruiters pagination stopped mid-board after an error, or the
   * advertised totalFound could not be fully collected). Reachable-but-partial
   * is a distinct outcome from empty/failed — see CompanyCrawlerCompanyOutcome.
   */
  partial?: boolean;
}

export interface BaseAdapter<TOptions extends BaseAdapterOptions = BaseAdapterOptions> {
  readonly source: AdapterSource;
  fetchJobs(options: TOptions): Promise<NormalizedJob[]>;
  getHealthMetrics(): AdapterHealthMetrics;
}
