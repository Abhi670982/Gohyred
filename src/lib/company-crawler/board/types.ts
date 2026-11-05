/**
 * Company Careers Crawler V2 — board-mode types.
 *
 * Re-architected from a company-driven model (CompanySource[] → ATS → jobs)
 * to an ATS/source-driven board model:
 *
 *   provider + boardId → CareerBoard registry → full board fetch (paged) →
 *   normalize (company-independent) → batch diff persist → Careers search.
 *
 * The board registry is the DB table `career_boards` (one row per
 * (provider, boardId)). A company NAME is never required to fetch a board —
 * it is enriched from board metadata / registry seeds.
 */

export type BoardCrawlOutcome =
  | "FULL_SUCCESS"
  | "EMPTY"
  | "PARTIAL"
  | "FAILED"
  | "RATE_LIMITED"
  | "UNSUPPORTED"
  | "SKIPPED";

export type BoardDiscoveryMethod =
  | "REGISTRY_SEED"
  | "DB_SEED"
  | "MANUAL"
  | "PROVIDER_INDEX"
  | "CAREERS_URL"
  | "SITEMAP"
  | "UNKNOWN";

/** Projection of a `career_boards` row used everywhere in the board crawler. */
export interface CareerBoardRow {
  id: string;
  provider: string;
  boardId: string;
  boardUrl: string | null;
  companyName: string | null;
  companyDomain: string | null;
  discoveryMethod: string;
  providerMeta: unknown;
  firstDiscoveredAt: Date;
  lastDiscoveredAt: Date | null;
  lastAttemptedAt: Date | null;
  lastSuccessfulCrawlAt: Date | null;
  lastJobCount: number;
  lastContentSignal: string | null;
  nextEligibleCrawlAt: Date | null;
  lastCrawlStatus: string;
  lastError: string | null;
  consecutiveFailures: number;
  isEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Minimal input used to seed/upsert a board into the registry. */
export interface BoardSeedInput {
  provider: string;
  boardId: string;
  boardUrl?: string | null;
  companyName?: string | null;
  companyDomain?: string | null;
  discoveryMethod?: BoardDiscoveryMethod;
}

/** Result of a bounded board fetch (raw provider payload, NOT normalized). */
export interface BoardFetchResult {
  provider: string;
  boardId: string;
  rawJobs: unknown[];
  /** Provider-reported total when available (e.g. Greenhouse meta.total). */
  totalFound: number | null;
  pagesFetched: number;
  /** Reachable but provably incomplete (cap hit / mid-pagination failure). */
  partial: boolean;
  /** The per-board hard job ceiling was reached. */
  maxJobsHit: boolean;
  error?: string | null;
}

/**
 * Flattened, ready-to-persist normalized board job.
 *
 * Identity (Level 1 — primary key driver, company NOT required upstream):
 *   sourceId     = `${provider}-${boardId}-${rawSourceJobId}`  (board-qualified)
 *   sourceJobKey = buildSourceJobKey("careers", sourceId)
 *   dedupeHash   = sha256(`careers:${company}:${boardId}:${rawSourceJobId}`)
 *   fingerprint  = buildCanonicalFingerprint({company,title,location,type})
 */
export interface BoardJobWrite {
  title: string;
  company: string;
  location: string;
  locationType: "remote" | "hybrid" | "onsite";
  city: string | null;
  country: string | null;
  isRemote: boolean;
  rawSourceJobId: string;
  sourceId: string;
  sourceJobId: string;
  sourceUrl: string | null;
  applyUrl: string | null;
  postedAtDate: Date | null;
  dateConfidence: "exact" | "estimated" | "unknown";
  dedupeHash: string;
  sourceJobKey: string | null;
  canonicalUrlKey: string | null;
  canonicalUrl: string | null;
  fingerprint: string;
  description: string | null;
  skills: string[];
  jobType: string;
  employmentType: string | null;
  experienceLevel: string | null;
  department: string | null;
  category: string | null;
  featured: boolean;
}

export interface BoardRunMetrics {
  boardsAttempted: number;
  boardsSuccess: number;
  boardsEmpty: number;
  boardsPartial: number;
  boardsFailed: number;
  boardsRateLimited: number;
  boardsUnsupported: number;
  boardsBackoffSkipped: number;
  boardsSkippedFresh: number;
  /** Distinct company names observed in normalized board jobs this run. */
  discoveredCompanies: number;
  /** Internal accumulator — distinct company names across boards this run. */
  discoveredCompanyNames: Set<string>;
  rawFetched: number;
  newInserted: number;
  existingUpdated: number;
  existingReactivated: number;
  existingUnchanged: number;
  duplicatesRemoved: number;
  rejected: number;
  closedJobs: number;
  reconcileSkipped: number;
  discoveredBoards: number;
  discoveredBoardsFromUrls: number;
  httpRequests: number;
  retries: number;
  durationMs: number;
  /** Egress optimization instrumentation */
  identityQueries?: number;
  identityRowsReturned?: number;
  descriptionHashQueries?: number;
  descriptionCandidateCount?: number;
  descriptionHashCandidates?: number;
  descriptionHashesReturned?: number;
  descriptionsFetched?: number;
  reconciliationQueries?: number;
  reconciliationRowsReturned?: number;
  companyRunInfo: Record<
    string,
    { outcome: BoardCrawlOutcome; reconciled: boolean; closedJobs: number; error?: string | null }
  >;
}

/** runSourceSync-compatible result so service.ts telemetry keeps working. */
export interface BoardCrawlRunResult {
  success: boolean;
  count: number;
  newJobs?: unknown[];
  metrics: BoardRunMetrics;
  error?: string | null;
}