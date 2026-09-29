/**
 * JobSpy — Normalization & Validation Core
 *
 * Pure, side-effect-free logic shared by the JobSpy CLI runner, the
 * programmatic runner and the unified orchestrator. Nothing here touches the
 * filesystem, the network or Prisma, so every rule below is directly unit
 * testable without live job boards.
 *
 * Responsibilities:
 *   - site-list parsing and validation against the JobSpy Site enum
 *   - posted-date parsing (the pipeline's most error-prone step)
 *   - the freshness cutoff rule
 *   - per-job validation with an explicit rejection reason
 *   - crawl-summary rendering
 */

import { parsePostedDateStrict } from "../parse-posted-date";
import { buildContentHash, buildJobIdentity } from "../job-identity";
import { canonicalizeUrl } from "../url-cleaner";
import type { JobSpyErrorCode } from "./jobspy-errors";

/**
 * Job boards supported by the pinned JobSpy release (`python-jobspy==1.1.82`,
 * `jobspy.typedefs.Site`). `google` is listed because JobSpy accepts it, but
 * its Google Jobs DOM selectors no longer resolve — see the per-site status
 * reporting for how that is surfaced instead of hidden.
 */
export const SUPPORTED_JOBSPY_SITES = [
  "indeed",
  "linkedin",
  "zip_recruiter",
  "glassdoor",
  "google",
  "bayt",
  "naukri",
  "bdjobs",
] as const;

export type JobSpySite = (typeof SUPPORTED_JOBSPY_SITES)[number];

/** Product freshness rule: opportunities older than this are rejected. */
export const JOBSPY_FRESHNESS_DAYS = 30;
export const JOBSPY_FRESHNESS_MS = JOBSPY_FRESHNESS_DAYS * 24 * 60 * 60 * 1000;

/** ── Site list handling ─────────────────────────────────────────────────── */

/** Split a comma-separated `--sites` value into normalized, de-duplicated names. */
export function parseSitesArg(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  for (const part of raw.split(",")) {
    const name = part.trim().toLowerCase();
    if (name) seen.add(name);
  }
  return Array.from(seen);
}

export interface PartitionedSites {
  /** Names JobSpy can actually scrape. */
  supported: string[];
  /** Names JobSpy would reject with `KeyError`; must never reach `scrape_jobs`. */
  unsupported: string[];
}

/**
 * Split requested sites into scrapable and unknown.
 *
 * This exists because `scrape_jobs` resolves names through `Site[NAME.upper()]`
 * and raises `KeyError` on the first unknown name — which aborts the entire
 * multi-site call and discards every successful site's results.
 */
export function partitionSites(sites: string[]): PartitionedSites {
  const supported: string[] = [];
  const unsupported: string[] = [];
  for (const site of sites) {
    if ((SUPPORTED_JOBSPY_SITES as readonly string[]).includes(site)) supported.push(site);
    else unsupported.push(site);
  }
  return { supported, unsupported };
}

// ── Posted-date parsing ────────────────────────────────────────────────────

export type DateParseStatus = "ok" | "missing" | "invalid";

export interface ParsedPostedDate {
  status: DateParseStatus;
  /** Absolute posting instant. Null unless `status === "ok"`. */
  date: Date | null;
  /** Normalized UTC ISO-8601 string, safe to persist and re-parse. */
  iso: string | null;
}

const ISO_DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const NAIVE_DATE_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?$/;
const HAS_EXPLICIT_ZONE = /(Z|z|[+-]\d{2}:?\d{2})$/;

/**
 * Parse a job-board posted date into an absolute instant.
 *
 * Three representations are handled explicitly:
 *
 *  1. **Date-only** (`2026-09-28`) and **naive** datetimes
 *     (`2026-09-28T00:00:00.000`) are treated as **UTC midnight**. JobSpy
 *     serialises `pandas.Timestamp` values without a zone, and the Python
 *     worker already interprets them as UTC. Passing such a string to
 *     `new Date()` directly made JavaScript reinterpret it in the *server's*
 *     local zone, shifting Indian postings by +05:30 and silently pushing
 *     fresh jobs across the 30-day boundary.
 *  2. **Explicitly zoned** values (`...Z`, `+05:30`) are honoured as-is.
 *  3. **Relative text** (`3 days ago`, `Today`) is delegated to the shared
 *     `parsePostedDateStrict`, which never invents a date.
 */
export function parseJobSpyPostedDate(
  raw: unknown,
  referenceNow: number = Date.now()
): ParsedPostedDate {
  if (raw === null || raw === undefined) return { status: "missing", date: null, iso: null };

  if (typeof raw === "number" && Number.isFinite(raw)) {
    // Epoch milliseconds.
    const date = new Date(raw);
    return Number.isNaN(date.getTime())
      ? { status: "invalid", date: null, iso: null }
      : { status: "ok", date, iso: date.toISOString() };
  }

  if (typeof raw !== "string") return { status: "invalid", date: null, iso: null };
  const text = raw.trim();
  if (!text) return { status: "missing", date: null, iso: null };

  let date: Date | null = null;

  if (ISO_DATE_ONLY.test(text)) {
    date = new Date(`${text}T00:00:00.000Z`);
  } else if (NAIVE_DATE_TIME.test(text)) {
    date = new Date(`${text.replace(" ", "T")}Z`);
  } else if (HAS_EXPLICIT_ZONE.test(text)) {
    date = new Date(text);
  } else {
    // Relative or otherwise human-readable board text ("3 days ago", "Today").
    // `parsePostedDateStrict` anchors those to wall-clock time; shift the result
    // onto the caller's reference clock so this function stays deterministic
    // and testable. JobSpy itself emits absolute timestamps, so this branch
    // only matters for defensive handling of other board formats.
    const relative = parsePostedDateStrict(text);
    if (relative) {
      date = new Date(relative.getTime() - (Date.now() - referenceNow));
    }
  }

  if (!date || Number.isNaN(date.getTime())) return { status: "invalid", date: null, iso: null };
  return { status: "ok", date, iso: date.toISOString() };
}

export type FreshnessVerdict = "valid" | "expired";

/**
 * Apply the 30-day product rule to an already-parsed date.
 *
 * The business requirement is unchanged (opportunities older than 30 days are
 * rejected); only the correctness of the comparison is fixed, because the
 * previous code compared a UTC instant against a locally-parsed one.
 */
export function evaluateFreshness(
  posted: ParsedPostedDate,
  referenceNow: number = Date.now(),
  windowMs: number = JOBSPY_FRESHNESS_MS
): FreshnessVerdict {
  if (posted.status !== "ok" || !posted.date) return "valid";
  return posted.date.getTime() < referenceNow - windowMs ? "expired" : "valid";
}

// ── Per-job validation & normalization ─────────────────────────────────────

export type JobRejectionReason =
  | "missing_title"
  | "missing_company"
  | "missing_site"
  | "missing_date"
  | "invalid_date"
  | "expired";

export interface NormalizedJobSpyJob {
  title: string;
  company: string;
  location: string;
  source: string;
  sourceId: string | null;
  sourceUrl: string;
  applyUrl: string;
  description: string;
  postedAtDate: Date;
  postedAtIso: string;
  jobType: string | null;
  isRemote: boolean;
  identity: ReturnType<typeof buildJobIdentity>;
  dedupeHash: string;
  raw: Record<string, unknown>;
}

export type NormalizeResult =
  | { ok: true; job: NormalizedJobSpyJob }
  | { ok: false; reason: JobRejectionReason };

/** Relative-age label used for the human-readable `postedAt` column. */
export function toRelativeDisplay(date: Date, referenceNow: number = Date.now()): string {
  const days = Math.floor((referenceNow - date.getTime()) / (24 * 60 * 60 * 1000));
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${days} days ago`;
}

/**
 * Validate and normalize one raw JobSpy record.
 *
 * Rejections are always attributed to an explicit reason so the run summary
 * can distinguish "board returned no company" from "board returned an
 * unparseable date". A record with no `site` is rejected rather than defaulted:
 * every JobSpy producer sets it, and defaulting to `indeed` would file
 * LinkedIn and Glassdoor postings under the wrong source, defeating
 * per-source identity and producing a second row for a job already stored.
 */
export function normalizeJobSpyJob(
  raw: Record<string, unknown>,
  referenceNow: number = Date.now()
): NormalizeResult {
  const title = String(raw.title ?? "").trim();
  if (!title) return { ok: false, reason: "missing_title" };

  const company = String(raw.company ?? "").trim();
  if (!company) return { ok: false, reason: "missing_company" };

  const source = String(raw.site ?? "").trim().toLowerCase();
  if (!source) return { ok: false, reason: "missing_site" };

  const posted = parseJobSpyPostedDate(raw.date_posted, referenceNow);
  if (posted.status === "missing") return { ok: false, reason: "missing_date" };
  if (posted.status === "invalid") return { ok: false, reason: "invalid_date" };
  if (evaluateFreshness(posted, referenceNow) === "expired") {
    return { ok: false, reason: "expired" };
  }

  const location = String(raw.location ?? "").trim();
  const sourceUrl = String(raw.job_url ?? "").trim();
  const directApplyUrl = String(raw.job_url_direct ?? "").trim();
  const applyUrl = directApplyUrl || sourceUrl;
  const canonicalApplyUrl = canonicalizeUrl(applyUrl) || applyUrl;
  const sourceId = raw.id === null || raw.id === undefined ? null : String(raw.id);
  const jobType = raw.job_type === null || raw.job_type === undefined ? null : String(raw.job_type);
  const description = String(raw.description ?? "");
  const isRemote = Boolean(raw.is_remote);

  const identity = buildJobIdentity({
    source,
    sourceJobId: sourceId,
    sourceUrl,
    applyUrl,
    company,
    title,
    location,
    employmentType: jobType,
  });

  const dedupeHash = buildContentHash({
    title,
    company,
    location,
    applyUrl,
    sourceUrl,
    description,
    postedAtDate: posted.date as Date,
    salary: null,
    employmentType: jobType,
    isRemote,
  });

  return {
    ok: true,
    job: {
      title,
      company,
      location,
      source,
      sourceId,
      sourceUrl,
      applyUrl: canonicalApplyUrl,
      description,
      postedAtDate: posted.date as Date,
      postedAtIso: posted.iso as string,
      jobType,
      isRemote,
      identity,
      dedupeHash,
      raw,
    },
  };
}

// ── Rejection tallying ─────────────────────────────────────────────────────

export type RejectionCounter = Record<JobRejectionReason, number>;

export function emptyRejectionCounter(): RejectionCounter {
  return {
    missing_title: 0,
    missing_company: 0,
    missing_site: 0,
    missing_date: 0,
    invalid_date: 0,
    expired: 0,
  };
}

export function tallyRejection(counter: RejectionCounter, reason: JobRejectionReason): void {
  counter[reason] += 1;
}

export function totalRejections(counter: RejectionCounter): number {
  return Object.values(counter).reduce((sum, n) => sum + n, 0);
}

// ── Per-site status (Python worker → Node boundary) ────────────────────────

export type SiteStatus = "ok" | "empty" | "failed" | "unsupported";

export interface SiteCardAccounting {
  /** Cards present in the DOM before de-duplication. */
  raw: number;
  /** Distinct postings after identity collapse. */
  unique: number;
  /**
   * Unique cards actually validated. Validation stops once `results_wanted` jobs
   * survive, so this can be lower than `unique`; without it the counts would not
   * reconcile.
   */
  examined: number;
  /** Postings that survived every validation rule. */
  valid: number;
  duplicates: number;
  /** Examined cards dropped, keyed by reason (`stale`, `location_mismatch`, ...). */
  rejected: Record<string, number>;
}

export interface SiteRequestAccounting {
  browserLaunches: number;
  contexts: number;
  pages: number;
  navigations: number;
  retries: number;
  challengeWaits: number;
  loadMoreFetches: number;
}

export interface SiteReport {
  site: string;
  status: SiteStatus;
  rawCount: number;
  acceptedCount: number;
  /** Short, already-redacted failure reason. */
  error?: string;
  /** Taxonomy code for a failed site. */
  errorCode?: JobSpyErrorCode;
  /** `results`, `empty` or `challenge` for browser-driven boards. */
  pageState?: string;
  /** Card-level accounting, when the board reports it. */
  cards?: SiteCardAccounting;
  /** Request cost of the scrape, when the board reports it. */
  requests?: SiteRequestAccounting;
}

export interface JobSpyRunMetadata {
  keywords?: string;
  location?: string;
  sites?: string[];
  results_requested?: number;
  total_raw_fetched?: number;
  accepted_count?: number;
  expired_count?: number;
  invalid_title_count?: number;
  invalid_company_count?: number;
  invalid_site_count?: number;
  missing_date_count?: number;
  invalid_date_count?: number;
  rejected_count?: number;
  /** Sites JobSpy could not scrape at all (per-site isolation). */
  site_failures?: Array<{ site: string; error: string; error_code?: string }>;
  /** Sites requested that this JobSpy release does not implement. */
  unsupported_sites?: string[];
  /** True when the worker ran but every site produced nothing. */
  all_sites_empty?: boolean;
  error?: string | null;
  portal_errors?: string[];
}

// ── Summary rendering ──────────────────────────────────────────────────────

export interface CrawlSummaryInput {
  mode: "DRY-RUN" | "PRODUCTION (DB Write)";
  sitesRequested: string[];
  siteReports: SiteReport[];
  rawJobs: number;
  validJobs: number;
  /** Rejections counted in the Node pipeline. */
  rejections: RejectionCounter;
  /** Rejections counted inside the Python worker. */
  workerRejections: RejectionCounter;
  duplicatesInDb: number;
  duplicatesInBatch: number;
  jobsWritten: number;
  failedConfigs: string[];
}

const STATUS_LABEL: Record<SiteStatus, string> = {
  ok: "SUCCESS",
  empty: "SUCCESS (0 results)",
  failed: "FAILED",
  unsupported: "UNSUPPORTED",
};

/**
 * Render the operator-facing crawl report.
 *
 * A partially successful run is labelled PARTIAL, and a run that produced
 * nothing is never described as a success — the two failure modes that made
 * blocked job boards look healthy.
 */
export function formatCrawlSummary(input: CrawlSummaryInput): string {
  const lines: string[] = [];
  const bar = "=".repeat(60);
  const dash = "-".repeat(60);

  const okSites = input.siteReports.filter((s) => s.status === "ok");
  const emptySites = input.siteReports.filter((s) => s.status === "empty");
  const failedSites = input.siteReports.filter(
    (s) => s.status === "failed" || s.status === "unsupported"
  );
  const producedJobs = okSites.some((s) => s.acceptedCount > 0);

  let verdict: "SUCCESS" | "PARTIAL" | "FAILED";
  if (input.failedConfigs.length > 0 && input.rawJobs === 0) verdict = "FAILED";
  else if (input.failedConfigs.length > 0 || failedSites.length > 0 || emptySites.length > 0) {
    verdict = input.rawJobs === 0 && okSites.length === 0 ? "FAILED" : "PARTIAL";
  } else {
    verdict = "SUCCESS";
  }
  if (!producedJobs && input.rawJobs === 0) verdict = "FAILED";

  const workerRejected = totalRejections(input.workerRejections);
  const pipelineRejected = totalRejections(input.rejections);

  lines.push(bar);
  lines.push("JOBSPY CRAWL SUMMARY");
  lines.push(bar);
  lines.push(`  Mode              : ${input.mode}`);
  lines.push(`  Overall status    : ${verdict}`);
  lines.push("");
  lines.push(`  Sites requested   : ${input.sitesRequested.length ? input.sitesRequested.join(", ") : "(none)"}`);
  lines.push(`  Sites successful  : ${okSites.length} [${okSites.map((s) => s.site).join(", ") || "-"}]`);
  lines.push(`  Sites empty       : ${emptySites.length} [${emptySites.map((s) => s.site).join(", ") || "-"}]`);
  lines.push(`  Sites failed      : ${failedSites.length} [${failedSites.map((s) => s.site).join(", ") || "-"}]`);
  lines.push(dash);
  lines.push(`  Raw jobs          : ${input.rawJobs}`);
  lines.push(`  Valid jobs        : ${input.validJobs}`);
  lines.push(`  Rejected (worker)  : ${workerRejected}`);
  lines.push(`    - no title      : ${input.workerRejections.missing_title}`);
  lines.push(`    - no company    : ${input.workerRejections.missing_company}`);
  lines.push(`    - no site       : ${input.workerRejections.missing_site}`);
  lines.push(`    - missing date  : ${input.workerRejections.missing_date}`);
  lines.push(`    - invalid date  : ${input.workerRejections.invalid_date}`);
  lines.push(`    - expired       : ${input.workerRejections.expired}`);
  lines.push(`  Rejected (pipeline): ${pipelineRejected}`);  lines.push(`    - no title      : ${input.rejections.missing_title}`);
  lines.push(`    - no company    : ${input.rejections.missing_company}`);
  lines.push(`    - no site       : ${input.rejections.missing_site}`);
  lines.push(`    - missing date  : ${input.rejections.missing_date}`);
  lines.push(`    - invalid date  : ${input.rejections.invalid_date}`);
  lines.push(`    - expired       : ${input.rejections.expired}`);
  lines.push(`  Duplicates in DB  : ${input.duplicatesInDb}`);
  lines.push(`  Duplicates in run : ${input.duplicatesInBatch}`);
  lines.push(`  Jobs written      : ${input.jobsWritten}`);
  lines.push(dash);
  lines.push("  Per-site results:");
  if (input.siteReports.length === 0) {
    lines.push("    (no site produced a result)");
  }
  for (const report of input.siteReports) {
    const label = STATUS_LABEL[report.status].padEnd(20);
    let line = `    ${report.site.padEnd(15)} ${label} raw=${report.rawCount} valid=${report.acceptedCount}`;
    if (report.pageState) line += ` state=${report.pageState}`;
    if (report.error) line += `  reason=${report.error}`;
    lines.push(line);
    if (report.cards) {
      const dropped = Object.entries(report.cards.rejected)
        .filter(([, n]) => n > 0)
        .map(([reason, n]) => `${reason}=${n}`)
        .join(" ");
      lines.push(
        `      cards: raw=${report.cards.raw} unique=${report.cards.unique} ` +
          `examined=${report.cards.examined} valid=${report.cards.valid} ` +
          `dupes=${report.cards.duplicates}` +
          (dropped ? `  rejected: ${dropped}` : "")
      );
    }
    if (report.requests) {
      const r = report.requests;
      lines.push(
        `      requests: navs=${r.navigations} retries=${r.retries} ` +
          `challenge_waits=${r.challengeWaits} load_more=${r.loadMoreFetches} ` +
          `(browsers=${r.browserLaunches} contexts=${r.contexts} pages=${r.pages})`
      );
    }
  }

  const reasons = input.siteReports
    .filter((s) => s.error)
    .map((s) => `    - ${s.site}: ${s.errorCode ?? "SITE_FAILED"}: ${s.error}`);
  for (const cfg of input.failedConfigs) reasons.push(`    - search config: ${cfg}`);

  lines.push(dash);
  if (reasons.length === 0) {
    lines.push("  Failure reasons   : None");
  } else {
    lines.push("  Failure reasons   :");
    for (const reason of reasons) lines.push(reason);
  }
  lines.push(bar);
  return lines.join("\n");
}
