import crypto from "crypto";
import { canonicalizeUrl } from "./url-cleaner";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * CANONICAL JOB IDENTITY
 * ─────────────────────────────────────────────────────────────────────────────
 * A deterministic, source-agnostic identity for a job so the SAME posting can
 * never be displayed twice — regardless of whether it was crawled from
 * LinkedIn, a company ATS, an aggregator, or a previous crawler run with
 * different tracking parameters.
 *
 * The fingerprint intentionally does NOT include the source name, the
 * provider-specific external ID, or the URL: those differ per provider for the
 * same posting (LinkedIn URL ≠ company ATS URL ≠ aggregator URL), which is
 * exactly why the old per-source hashes created thousands of duplicate rows.
 *
 * Identity model (matching the product spec):
 *   normalized company + normalized title + normalized location
 *   + normalized employment type
 *
 * Normalization collapses case, whitespace, punctuation, dashes, and common
 * location/country suffixes so "Senior Software Engineer", "senior software
 * engineer", "Senior Software Engineer — India" etc. compare as ONE job —
 * while genuinely different locations/companies stay separate.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const DASH_RE = /[\u2013\u2014\u2015\u2012\u2212-]/g; // en/em/horizontal dashes
const PUNCT_RE = /[|/•·–—,;:()[\]]/g; // separators / bullets / brackets → space
const WS_RE = /\s+/g;
const NON_WORD_RE = /[^\p{L}\p{N}\s]/gu;

/**
 * Core text normalizer used for every identity field.
 * Lowercases, normalizes dashes/separators to spaces, collapses whitespace,
 * and drops remaining punctuation. Deterministic and stable across runs.
 */
export function normalizeIdentityText(input: string | null | undefined): string {
  if (!input) return "";
  return input
    .toLowerCase()
    .replace(DASH_RE, " ")
    .replace(PUNCT_RE, " ")
    .replace(NON_WORD_RE, " ")
    .replace(WS_RE, " ")
    .trim();
}

/** Strips trailing country tokens ("india", "in", "remote") used as pure
 *  location-suffix noise so "Chennai, Tamil Nadu, India" ≡ "Chennai, Tamil Nadu". */
function stripLocationSuffixes(norm: string): string {
  const parts = norm.split(" ");
  while (parts.length > 1) {
    const last = parts[parts.length - 1];
    if (last === "india" || last === "in" || last === "remote") {
      parts.pop();
    } else {
      break;
    }
  }
  return parts.join(" ");
}

export function normalizeLocation(input: string | null | undefined): string {
  return stripLocationSuffixes(normalizeIdentityText(input));
}

/** Maps employment-type variants to one canonical token (empty = unknown). */
export function normalizeEmploymentType(type: string | null | undefined): string {
  const t = normalizeIdentityText(type);
  if (!t) return "";
  if (t.includes("full")) return "fulltime";
  if (t.includes("part")) return "parttime";
  if (t.includes("contract")) return "contract";
  if (t.includes("intern")) return "internship";
  if (t.includes("freelance") || t.includes("free") || t.includes("gig")) return "freelance";
  return t;
}

export interface FingerprintInput {
  company?: string | null;
  title?: string | null;
  location?: string | null;
  /** employment type / job type: "full-time" | "Full Time" | "full_time" | ... */
  employmentType?: string | null;
  /** Prisma Job.type enum value or plain string */
  type?: string | null;
}

export function normalizeTitle(input: string | null | undefined): string {
  let base = normalizeIdentityText(input);
  if (!base) return "";

  // Strip noise words
  const NOISE_WORDS = [
    "senior", "sr",
    "junior", "jr",
    "associate", "lead", "principal",
    "remote", "wfh",
    "hiring", "urgent", "immediate",
    "work from home", "full time", "part time", "contract"
  ];

  for (const word of NOISE_WORDS) {
    const regex = new RegExp(`\\b${word}\\b`, "g");
    base = base.replace(regex, "");
  }

  return base.replace(WS_RE, " ").trim();
}

/**
 * Deterministic canonical fingerprint for a job.
 *
 * The same posting crawled by different providers, with different tracking
 * URLs, or with case/whitespace differences ALWAYS yields the same fingerprint.
 * Genuinely different jobs (different company, title, or location) yield
 * different fingerprints.
 */
export function buildCanonicalFingerprint(input: FingerprintInput): string {
  const company = normalizeCompany(input.company);
  const title = normalizeTitle(input.title);
  const location = normalizeLocation(input.location);
  const empType = normalizeEmploymentType(input.employmentType ?? input.type);

  const key = [company, title, location, empType].filter(Boolean).join("|");
  return crypto.createHash("sha256").update(`gohyred-job:${key}`).digest("hex");
}

export interface FingerprintableJob {
  id?: string;
  title?: string | null;
  company?: string | null;
  location?: string | null;
  employmentType?: string | null;
  type?: string | null;
  applyUrl?: string | null;
  sourceUrl?: string | null;
  description?: string | null;
  fetchedAt?: Date | string | null;
  isActive?: boolean;
  source?: string | null;
  createdAt?: Date | string | null;
}

/**
 * Best-record selection between two jobs sharing the same fingerprint.
 * Prefers the most complete, freshest, "most official" record:
 *   1. has an apply/source URL
 *   2. has a description
 *   3. freshest fetchedAt (most recently crawled)
 *   4. company-career / official source over third-party aggregator
 *   5. deterministic id tiebreak
 */
export function isBetterJobRecord(a: FingerprintableJob, b: FingerprintableJob): boolean {
  const score = (j: FingerprintableJob): number => {
    let s = 0;
    if (j.applyUrl || j.sourceUrl) s += 8;
    if (j.description && j.description.length > 50) s += 4;
    if (j.isActive === true) s += 2;
    const src = (j.source || "").toLowerCase();
    if (src === "careers" || src === "company_career" || src === "company_website") s += 3;
    else if (src === "wellfound") s += 1;
    return s;
  };
  const sa = score(a);
  const sb = score(b);
  if (sa !== sb) return sa > sb;

  const fa = a.fetchedAt ? new Date(a.fetchedAt).getTime() : 0;
  const fb = b.fetchedAt ? new Date(b.fetchedAt).getTime() : 0;
  if (fa !== fb) return fa > fb;

  const ca = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const cb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (ca !== cb) return ca > cb;

  return String(a.id || "").localeCompare(String(b.id || "")) < 0;
}

/** Strips common legal/country suffixes from company names so "Accenture in India"
 *  ≡ "Accenture", "Infosys Technologies Pvt. Ltd." ≡ "Infosys". Only applied when
 *  the remaining base is still meaningful (>= 3 chars) to avoid collapsing
 *  genuinely distinct companies. */
export function normalizeCompany(input: string | null | undefined): string {
  const base = normalizeIdentityText(input);
  if (!base) return "";

  const SUFFIXES = [
    " private limited",
    " private ltd",
    " pvt ltd",
    " pvt limited",
    " limited",
    " ltd",
    " llc",
    " inc",
    " incorporated",
    " corporation",
    " corp",
    " technologies",
    " technology",
    " solutions",
    " systems",
    " group",
    " holdings",
    " in india",
    " india",
    " india pvt ltd",
    " india private limited",
  ];

  let candidate = base;
  let stripped = false;
  for (const suffix of SUFFIXES) {
    if (candidate.endsWith(suffix)) {
      const trimmed = candidate.slice(0, -suffix.length).trim();
      if (trimmed.length >= 3) {
        candidate = trimmed;
        stripped = true;
      }
    }
  }

  if (!stripped) return base;
  return candidate;
}

/** Normalizes a source-provided job ID (trim, lowercase, collapse spaces). */
export function normalizeSourceJobId(id: string | null | undefined): string {
  if (!id) return "";
  return String(id).trim().toLowerCase();
}

/**
 * LEVEL 1 — strongest identity: source + stable source-provided job ID.
 * Deterministic across crawls and pages; never depends on crawl time.
 * Returns null when no stable sourceJobId is available.
 */
export function buildSourceJobKey(source: string | null | undefined, sourceJobId: string | null | undefined): string | null {
  const src = normalizeIdentityText(source);
  const id = normalizeSourceJobId(sourceJobId);
  if (!src || !id) return null;
  return crypto.createHash("sha256").update(`gohyred-job-id:${src}:${id}`).digest("hex");
}

/**
 * LEVEL 2 — canonical source URL identity.
 * Uses the URL canonicalizer so tracking parameters never split one job.
 */
export function buildCanonicalUrlKey(rawUrl: string | null | undefined): string | null {
  const canonical = canonicalizeUrl(rawUrl);
  if (!canonical) return null;
  return crypto.createHash("sha256").update(`gohyred-job-url:${canonical}`).digest("hex");
}

export interface JobIdentityInput {
  source?: string | null;
  sourceJobId?: string | null;
  sourceUrl?: string | null;
  applyUrl?: string | null;
  company?: string | null;
  title?: string | null;
  location?: string | null;
  employmentType?: string | null;
  type?: string | null;
}

export interface JobIdentity {
  /** LEVEL 1 — source + sourceJobId (strongest). Null when no stable ID. */
  sourceJobKey: string | null;
  /** LEVEL 2 — canonical URL. Null when no URL. */
  canonicalUrlKey: string | null;
  /** LEVEL 3 — canonical content fingerprint (company+title+location+type). */
  fingerprint: string;
  /** Canonicalized source URL (for storage / display). */
  canonicalUrl: string | null;
}

/**
 * Resolves the complete multi-level identity for a job.
 * The same actual job always resolves to the same three keys — regardless of
 * provider, tracking parameters, URL variants, or crawl day.
 */
export function buildJobIdentity(input: JobIdentityInput): JobIdentity {
  const fingerprint = buildCanonicalFingerprint({
    company: input.company,
    title: input.title,
    location: input.location,
    employmentType: input.employmentType,
    type: input.type,
  });

  const sourceJobKey = buildSourceJobKey(input.source, input.sourceJobId);
  const canonicalUrl = canonicalizeUrl(input.sourceUrl || input.applyUrl);
  const canonicalUrlKey = buildCanonicalUrlKey(canonicalUrl);

  return { sourceJobKey, canonicalUrlKey, fingerprint, canonicalUrl };
}

/**
 * Content hash used for change detection: an existing job whose content hash
 * is identical is SKIPPED (no DB write, no detail re-fetch) instead of being
 * updated. Deterministic; does not include crawl time.
 */
export function buildContentHash(job: {
  title?: string | null;
  company?: string | null;
  location?: string | null;
  applyUrl?: string | null;
  sourceUrl?: string | null;
  description?: string | null;
  postedAtDate?: Date | string | null;
  salary?: string | null;
  employmentType?: string | null;
  isRemote?: boolean | null;
}): string {
  const posted = job.postedAtDate ? new Date(job.postedAtDate).getTime() : "";
  const desc = normalizeIdentityText((job.description || "").slice(0, 2000));
  const key = [
    normalizeIdentityText(job.title),
    normalizeIdentityText(job.company),
    normalizeIdentityText(job.location),
    canonicalizeUrl(job.applyUrl) || "",
    canonicalizeUrl(job.sourceUrl) || "",
    desc,
    posted,
    normalizeIdentityText(job.salary),
    normalizeIdentityText(job.employmentType),
    job.isRemote ? "remote" : "",
  ].join("|");
  return crypto.createHash("sha256").update(`gohyred-job-content:${key}`).digest("hex");
}

/**
 * Global in-memory deduplication by canonical fingerprint.
 * Keeps ONE record per fingerprint (the "best" one) and drops the rest.
 * Order of the returned array is stable (order of first occurrence).
 */
export function dedupeJobsByFingerprint<T extends FingerprintableJob>(
  jobs: T[],
  fingerprintOf: (job: T) => string = (j) => buildCanonicalFingerprint(j)
): { unique: T[]; removed: T[]; fingerprintGroups: Map<string, T[]> } {
  const groups = new Map<string, T[]>();
  for (const job of jobs) {
    const fp = fingerprintOf(job);
    const list = groups.get(fp);
    if (list) list.push(job);
    else groups.set(fp, [job]);
  }

  const unique: T[] = [];
  const removed: T[] = [];
  for (const [fp, list] of groups) {
    let best: T = list[0];
    for (let i = 1; i < list.length; i++) {
      if (isBetterJobRecord(list[i], best)) {
        best = list[i];
      }
    }
    unique.push(best);
    for (const other of list) {
      if (other !== best) removed.push(other);
    }
    void fp;
  }

  return { unique, removed, fingerprintGroups: groups };
}

/** Convenience: fingerprint helper for Prisma Job rows (enum `type`). */
export function fingerprintOfDbJob(job: { company?: string | null; title?: string | null; location?: string | null; type?: string | null; jobType?: string | null }): string {
  return buildCanonicalFingerprint({
    company: job.company,
    title: job.title,
    location: job.location,
    employmentType: job.type ?? job.jobType,
  });
}

/**
 * Server-side GLOBAL dedup for Prisma Job rows. This is the authoritative
 * guarantee that a user can never see two cards for the same job, even if a
 * stray duplicate row ever exists in the DB: it keeps ONE record per canonical
 * fingerprint (preferring the stored `fingerprint` column when present).
 */
export function dedupeDbJobs<T extends { fingerprint?: string | null; company?: string | null; title?: string | null; location?: string | null; type?: string | null; jobType?: string | null }>(jobs: T[]): { unique: T[]; removed: T[] } {
  const { unique, removed } = dedupeJobsByFingerprint(jobs, (j) => j.fingerprint || fingerprintOfDbJob(j));
  return { unique, removed };
}
