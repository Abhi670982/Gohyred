/**
 * Startup Radar — Currently Hiring & Delhi NCR Hiring Roles Domain Engine
 *
 * Core Business Rules:
 *   A startup is marked "Currently Hiring" iff:
 *     1. Startup itself is located in Delhi NCR (isStartupInDelhiNcr).
 *     2. Startup has at least one eligible active hiring role.
 *     3. The hiring role's job location is also explicitly in Delhi NCR (isJobInDelhiNcr).
 *     4. The job's createdAt timestamp is within the last 21 days (isJobFreshWithin21Days).
 *     5. The job is currently active and unexpired (isJobCurrentlyActive).
 *     6. Reliable company matching without loose fuzzy false positives (doesJobBelongToStartup).
 *
 * Performance / Egress Safety:
 *   - Batch evaluation executes in ONE single indexed query for all active jobs within 21 days.
 *   - 0 N+1 queries.
 *   - Slim field selection (0 descriptions, 0 embeddings, 0 HTML).
 */

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { REGIONS } from "./constants";
import { canonicalNcrCity, mentionsNcrCity } from "./address";
import { normalizeCompanyName } from "./company-normalizer";
import { getStartupRadarActiveJobWhereClause, STARTUP_RADAR_MAX_JOB_AGE_DAYS } from "./job-freshness";

export const MAX_HIRING_ROLES_PER_STARTUP = 5;

// Physical NCR keywords for job location matching
const PHYSICAL_NCR_KEYWORDS = [
  "delhi",
  "new delhi",
  "gurugram",
  "gurgaon",
  "noida",
  "greater noida",
  "faridabad",
  "ghaziabad",
  "okhla",
  "cyber city",
  "cybercity",
  "connaught place",
  "aerocity",
  "manesar",
  "sahibabad",
  "saket",
] as const;

const NCR_STATE_CODE_PATTERNS = [
  /\bdl\s*,\s*in\b/i,
  /\bdelhi\s*,\s*in\b/i,
  /\bhr\s*,\s*in\b/i,
  /\bup\s*,\s*in\b/i,
];

export interface HiringRoleSummary {
  id: string;
  title: string;
  company: string;
  location: string | null;
  city?: string | null;
  postedAt?: string | null;
  postedAtDate?: string | null;
  createdAt: string;
  source: string | null;
  jobUrl: string | null;
  department?: string | null;
  type?: string | null;
}

export interface StartupHiringStatus {
  currentlyHiring: boolean;
  hiringRoleCount: number;
  hiringRoles: HiringRoleSummary[];
}

export type HiringExclusionReason =
  | "STARTUP_LOCATION_OUTSIDE_DELHI_NCR"
  | "JOB_LOCATION_OUTSIDE_DELHI_NCR"
  | "JOB_OLDER_THAN_21_DAYS"
  | "JOB_EXPIRED"
  | "JOB_INACTIVE"
  | "COMPANY_NOT_MATCHED";

export interface JobHiringEvaluation {
  eligible: boolean;
  exclusionReason?: HiringExclusionReason;
}

/**
 * 1. Startup Location Check: Determines if a startup is located in Delhi NCR.
 * Checks coordinate bounds if available, or verified city/area/location text.
 */
export function isStartupInDelhiNcr(startup: {
  latitude?: number | null;
  longitude?: number | null;
  city?: string | null;
  area?: string | null;
  location?: string | null;
}): boolean {
  if (!startup) return false;

  // 1. Coordinate check against Delhi NCR bounding box
  if (startup.latitude != null && startup.longitude != null) {
    const [south, west, north, east] = REGIONS["Delhi NCR"].bounds;
    const inBounds =
      startup.latitude >= south &&
      startup.latitude <= north &&
      startup.longitude >= west &&
      startup.longitude <= east;
    if (inBounds) return true;
  }

  // 2. Textual city / area / location check
  if (mentionsNcrCity(startup.city) || canonicalNcrCity(startup.city) !== null) {
    return true;
  }
  if (mentionsNcrCity(startup.area) || canonicalNcrCity(startup.area) !== null) {
    return true;
  }
  if (mentionsNcrCity(startup.location) || canonicalNcrCity(startup.location) !== null) {
    return true;
  }

  // Fallback check for common "delhi" in city/area string
  const cityLower = (startup.city || "").toLowerCase();
  const areaLower = (startup.area || "").toLowerCase();
  const locLower = (startup.location || "").toLowerCase();
  if (cityLower.includes("delhi") || cityLower.includes("gurugram") || cityLower.includes("gurgaon") || cityLower.includes("noida")) {
    return true;
  }
  if (areaLower.includes("delhi") || areaLower.includes("gurugram") || areaLower.includes("gurgaon") || areaLower.includes("noida")) {
    return true;
  }
  if (locLower.includes("delhi") || locLower.includes("gurugram") || locLower.includes("gurgaon") || locLower.includes("noida")) {
    return true;
  }

  return false;
}

/**
 * 2. Job Location Check: Determines if a job's physical work location is in Delhi NCR.
 * Plain "Remote" without explicit Delhi NCR location text is NOT counted as Delhi NCR.
 */
export function isJobInDelhiNcr(job: {
  location?: string | null;
  city?: string | null;
  country?: string | null;
  isRemote?: boolean | null;
}): boolean {
  if (!job) return false;

  const rawLoc = (job.location || "").trim();
  const rawCity = (job.city || "").trim();

  // Helper: check a single text segment for physical NCR indicators
  const matchesPhysicalNcr = (text: string): boolean => {
    if (!text) return false;
    const lower = text.toLowerCase().trim();

    // Guard against foreign locations e.g. "Delhi, OH"
    if (lower.includes("delhi, oh") || lower.includes("delhi, usa") || lower.includes("delhi township")) {
      return false;
    }

    // Explicit NCR keywords
    for (const kw of PHYSICAL_NCR_KEYWORDS) {
      if (lower.includes(kw)) return true;
    }

    // State codes (DL, IN / HR, IN / UP, IN)
    for (const pattern of NCR_STATE_CODE_PATTERNS) {
      if (pattern.test(lower)) {
        if (!lower.includes(", us") && !lower.includes(", usa") && !lower.includes(", united states")) {
          return true;
        }
      }
    }

    return false;
  };

  if (matchesPhysicalNcr(rawLoc) || matchesPhysicalNcr(rawCity)) {
    return true;
  }

  // Multi-location segment check (e.g. "Gurugram, Haryana; Bengaluru, Karnataka")
  const delimiters = [";", "/"];
  for (const delim of delimiters) {
    if (rawLoc.includes(delim)) {
      const parts = rawLoc.split(delim);
      for (const part of parts) {
        if (matchesPhysicalNcr(part)) return true;
      }
    }
  }

  return false;
}

/**
 * 3. Job Freshness Check: Job createdAt must be within the last 21 days.
 */
export function isJobFreshWithin21Days(job: { createdAt: Date | string }): boolean {
  if (!job?.createdAt) return false;
  const createdDate = job.createdAt instanceof Date ? job.createdAt : new Date(job.createdAt);
  const now = new Date();
  const maxAgeCutoff = new Date(now.getTime() - STARTUP_RADAR_MAX_JOB_AGE_DAYS * 24 * 60 * 60 * 1000);
  return createdDate >= maxAgeCutoff;
}

/**
 * 4. Job Active & Lifecycle Check: Must be active and not expired.
 */
export function isJobCurrentlyActive(job: {
  isActive?: boolean | null;
  expiresAt?: Date | string | null;
}): boolean {
  if (job.isActive === false) return false;
  if (job.expiresAt) {
    const exp = job.expiresAt instanceof Date ? job.expiresAt : new Date(job.expiresAt);
    if (exp <= new Date()) return false;
  }
  return true;
}

/**
 * 5. Startup ↔ Job Association Check.
 * Matches canonical normalized company names or raw lowercase company names.
 * Avoids fuzzy substring false positives.
 */
export function doesJobBelongToStartup(
  job: { company?: string | null; normalizedCompany?: string | null },
  startup: { name: string }
): boolean {
  if (!job || !startup?.name) return false;

  const startupNorm = normalizeCompanyName(startup.name);
  const startupRawLower = startup.name.toLowerCase().trim();

  const jobNorm = normalizeCompanyName(job.normalizedCompany || job.company);
  const jobCompanyRawLower = (job.company || "").toLowerCase().trim();
  const jobNormalizedFieldRawLower = (job.normalizedCompany || "").toLowerCase().trim();

  // 1. Exact normalized name match
  if (startupNorm && jobNorm && startupNorm === jobNorm) {
    return true;
  }

  // 2. Exact lowercase string match
  if (startupRawLower && (jobCompanyRawLower === startupRawLower || jobNormalizedFieldRawLower === startupRawLower)) {
    return true;
  }

  return false;
}

/**
 * JOB-side derived keys of the association rule.
 *
 * Deliberately declared here, next to doesJobBelongToStartup(), so the indexed
 * batch path and the canonical single-pair rule cannot drift apart: any future
 * change to the rule has to be made in one place to keep them equal.
 *
 * Mirrors doesJobBelongToStartup() exactly — it requires BOTH sides of a
 * comparison to be non-empty, so empty/blank keys are dropped here too.
 */
function jobAssociationKeys(job: {
  company?: string | null;
  normalizedCompany?: string | null;
}): string[] {
  const keys: string[] = [];
  const push = (value: string | null | undefined) => {
    if (value && !keys.includes(value)) keys.push(value);
  };
  push(normalizeCompanyName(job.normalizedCompany || job.company));
  push((job.company || "").toLowerCase().trim());
  push((job.normalizedCompany || "").toLowerCase().trim());
  return keys;
}

/** STARTUP-side derived keys of the association rule. */
function startupAssociationKeys(startup: { name?: string | null }): string[] {
  const keys: string[] = [];
  const push = (value: string | null | undefined) => {
    if (value && !keys.includes(value)) keys.push(value);
  };
  const name = startup?.name;
  if (!name) return keys; // matches doesJobBelongToStartup()'s !startup?.name guard
  push(normalizeCompanyName(name));
  push(name.toLowerCase().trim());
  return keys;
}

/**
 * Index one side of the startup↔job association so batch callers do not run a
 * nested startups × jobs scan.
 *
 * doesJobBelongToStartup() is a pure equality rule over the keys above, so the
 * nested scan is really an equality join. Building one Map per key turns
 * O(startups × jobs) association checks into O(startups + jobs).
 *
 * The map holds ORIGINAL ARRAY INDICES (not the job objects) so a lookup can
 * restore input order exactly like Array.prototype.filter() did.
 */
export function buildStartupJobAssociationIndex<
  T extends { company?: string | null; normalizedCompany?: string | null },
>(jobs: readonly T[]): Map<string, number[]> {
  const index = new Map<string, number[]>();
  for (let i = 0; i < jobs.length; i++) {
    for (const key of jobAssociationKeys(jobs[i])) {
      const bucket = index.get(key);
      if (bucket) {
        bucket.push(i);
      } else {
        index.set(key, [i]);
      }
    }
  }
  return index;
}

/**
 * Returns every job associated with `startup`, in the SAME order as the
 * equivalent `jobs.filter((j) => doesJobBelongToStartup(j, startup))` scan:
 * a job matched through more than one key appears exactly once.
 */
export function matchJobsToStartupViaIndex<
  T extends { company?: string | null; normalizedCompany?: string | null },
>(index: Map<string, number[]>, jobs: readonly T[], startup: { name?: string | null }): T[] {
  const keys = startupAssociationKeys(startup);
  if (keys.length === 0 || jobs.length === 0) return [];

  let matched: number[] | null = null;
  for (const key of keys) {
    const bucket = index.get(key);
    if (!bucket || bucket.length === 0) continue;
    if (matched === null) {
      matched = bucket.slice();
    } else {
      for (const i of bucket) matched.push(i);
    }
  }
  if (matched === null || matched.length === 0) return [];

  // Sort + dedupe adjacent to keep input order and collapse jobs that matched
  // under more than one key, matching filter() semantics exactly.
  if (matched.length > 1) matched.sort((a, b) => a - b);
  const out: T[] = [];
  let previous = -1;
  for (const i of matched) {
    if (i === previous) continue;
    previous = i;
    out.push(jobs[i]);
  }
  return out;
}

/**
 * Detailed evaluation helper for debugging / audit logs.
 */
export function evaluateJobHiringEligibility(
  job: {
    company?: string | null;
    normalizedCompany?: string | null;
    location?: string | null;
    city?: string | null;
    country?: string | null;
    isRemote?: boolean | null;
    isActive?: boolean | null;
    expiresAt?: Date | string | null;
    createdAt: Date | string;
  },
  startup: {
    name: string;
    latitude?: number | null;
    longitude?: number | null;
    city?: string | null;
    area?: string | null;
    location?: string | null;
  }
): JobHiringEvaluation {
  if (!isStartupInDelhiNcr(startup)) {
    return { eligible: false, exclusionReason: "STARTUP_LOCATION_OUTSIDE_DELHI_NCR" };
  }
  if (!doesJobBelongToStartup(job, startup)) {
    return { eligible: false, exclusionReason: "COMPANY_NOT_MATCHED" };
  }
  if (!isJobCurrentlyActive(job)) {
    return {
      eligible: false,
      exclusionReason: job.isActive === false ? "JOB_INACTIVE" : "JOB_EXPIRED",
    };
  }
  if (!isJobFreshWithin21Days(job)) {
    return { eligible: false, exclusionReason: "JOB_OLDER_THAN_21_DAYS" };
  }
  if (!isJobInDelhiNcr(job)) {
    return { eligible: false, exclusionReason: "JOB_LOCATION_OUTSIDE_DELHI_NCR" };
  }

  return { eligible: true };
}

/**
 * Format raw Job record to slim HiringRoleSummary.
 */
export function formatHiringRoleSummary(job: {
  id: string;
  title: string;
  company: string;
  location?: string | null;
  city?: string | null;
  postedAt?: string | null;
  postedAtDate?: Date | string | null;
  createdAt: Date | string;
  source?: string | null;
  applyUrl?: string | null;
  sourceUrl?: string | null;
  department?: string | null;
  type?: string | null;
}): HiringRoleSummary {
  return {
    id: job.id,
    title: job.title,
    company: job.company,
    location: job.location || job.city || "Delhi NCR",
    city: job.city || undefined,
    postedAt: job.postedAt || undefined,
    postedAtDate: job.postedAtDate
      ? job.postedAtDate instanceof Date
        ? job.postedAtDate.toISOString()
        : String(job.postedAtDate)
      : undefined,
    createdAt: job.createdAt instanceof Date ? job.createdAt.toISOString() : String(job.createdAt),
    source: job.source || null,
    jobUrl: job.applyUrl || job.sourceUrl || null,
    department: job.department || undefined,
    type: job.type || undefined,
  };
}

/**
 * Batch compute hiring status for a list of startups in ONE single bounded query.
 * Guarantees zero N+1 database operations.
 */
export async function computeStartupHiringMap(
  startups: Array<{
    id: string;
    name: string;
    latitude?: number | null;
    longitude?: number | null;
    city?: string | null;
    area?: string | null;
    location?: string | null;
  }>
): Promise<Map<string, StartupHiringStatus>> {
  const result = new Map<string, StartupHiringStatus>();
  if (!startups || startups.length === 0) return result;

  // 1. Filter startups: Only Delhi NCR startups are eligible for hiring status
  const ncrStartups = startups.filter(isStartupInDelhiNcr);
  const ncrStartupNames = new Set<string>();
  const startupByNormName = new Map<string, typeof startups[0][]>();

  const candidateNormalizedNames = new Set<string>();
  const candidateRawLowerNames = new Set<string>();

  const COMMON_LEGAL_SUFFIXES_RE = /\b(private limited|pvt ltd|pvt\. ltd\.?|pvt limited|limited|ltd\.?|inc\.?|incorporated|llc|l\.l\.c\.|corp\.?|corporation|llp|l\.l\.p\.)\s*$/i;

  for (const s of ncrStartups) {
    const norm = normalizeCompanyName(s.name);
    const raw = s.name.toLowerCase().trim();
    if (norm) {
      ncrStartupNames.add(norm);
      candidateNormalizedNames.add(norm);
      const list = startupByNormName.get(norm) || [];
      list.push(s);
      startupByNormName.set(norm, list);
    }
    if (raw) {
      ncrStartupNames.add(raw);
      candidateRawLowerNames.add(raw);
      const stripped = raw.replace(COMMON_LEGAL_SUFFIXES_RE, "").trim();
      if (stripped && stripped !== raw) {
        candidateRawLowerNames.add(stripped);
      }
      const list = startupByNormName.get(raw) || [];
      list.push(s);
      startupByNormName.set(raw, list);
    }
  }

  // If no Delhi NCR startups or candidate company names, return empty hiring status for all
  if (ncrStartups.length === 0 || (candidateNormalizedNames.size === 0 && candidateRawLowerNames.size === 0)) {
    for (const s of startups) {
      result.set(s.id, { currentlyHiring: false, hiringRoleCount: 0, hiringRoles: [] });
    }
    return result;
  }

  // 2. Fetch fresh, active jobs bounded to candidate startups in ONE single query
  const activeJobClause = getStartupRadarActiveJobWhereClause();

  const companyFilters: Prisma.JobWhereInput[] = [];
  const normList = Array.from(candidateNormalizedNames);
  if (normList.length > 0) {
    companyFilters.push({ normalizedCompany: { in: normList } });
    companyFilters.push({ company: { in: normList, mode: "insensitive" } });
  }
  const rawList = Array.from(candidateRawLowerNames);
  if (rawList.length > 0) {
    companyFilters.push({ normalizedCompany: { in: rawList } });
    companyFilters.push({ company: { in: rawList, mode: "insensitive" } });
  }

  const recentJobs = await prisma.job.findMany({
    where: {
      AND: [
        activeJobClause,
        { OR: companyFilters },
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      title: true,
      company: true,
      normalizedCompany: true,
      location: true,
      city: true,
      country: true,
      isRemote: true,
      postedAt: true,
      postedAtDate: true,
      createdAt: true,
      source: true,
      applyUrl: true,
      sourceUrl: true,
      department: true,
      type: true,
    },
  });

  // 3. Group and filter eligible Delhi NCR jobs per startup
  const eligibleJobsByStartupId = new Map<string, HiringRoleSummary[]>();

  for (const job of recentJobs) {
    // Location check: must be physically in Delhi NCR
    if (!isJobInDelhiNcr(job)) {
      continue;
    }

    const jobNorm = normalizeCompanyName(job.normalizedCompany || job.company);
    const jobRaw = (job.company || "").toLowerCase().trim();

    // Look up candidate matching startups
    const matchedStartups = [
      ...(startupByNormName.get(jobNorm) || []),
      ...(startupByNormName.get(jobRaw) || []),
    ];

    const uniqueMatchedStartups = Array.from(new Set(matchedStartups));

    for (const startup of uniqueMatchedStartups) {
      if (doesJobBelongToStartup(job, startup)) {
        const list = eligibleJobsByStartupId.get(startup.id) || [];
        list.push(formatHiringRoleSummary(job));
        eligibleJobsByStartupId.set(startup.id, list);
      }
    }
  }

  // 4. Assemble final StartupHiringStatus for every input startup
  for (const s of startups) {
    if (!isStartupInDelhiNcr(s)) {
      result.set(s.id, { currentlyHiring: false, hiringRoleCount: 0, hiringRoles: [] });
      continue;
    }

    const allRoles = eligibleJobsByStartupId.get(s.id) || [];
    const hiringRoleCount = allRoles.length;
    const currentlyHiring = hiringRoleCount > 0;
    const boundedRoles = allRoles.slice(0, MAX_HIRING_ROLES_PER_STARTUP);

    result.set(s.id, {
      currentlyHiring,
      hiringRoleCount,
      hiringRoles: boundedRoles,
    });
  }

  return result;
}

export interface GetEligibleStartupHiringJobsOptions {
  page?: number;
  limit?: number;
  fullDetails?: boolean;
}

export interface EligibleStartupHiringResult {
  currentlyHiring: boolean;
  hiringRoleCount: number;
  hiringRoles: HiringRoleSummary[];
  totalCount: number;
  jobs: any[];
}

/** Hard safety limit to prevent unbounded memory allocation per company */
const MAX_CANDIDATE_JOBS = 200;

/**
 * Single canonical source of truth for resolving eligible hiring roles for a startup.
 *
 * Enforces:
 *   1. Startup itself is located in Delhi NCR (isStartupInDelhiNcr).
 *   2. Startup ↔ Job company association (doesJobBelongToStartup).
 *   3. Job is active and not expired (isJobCurrentlyActive).
 *   4. Job createdAt is within the last 21 days (isJobFreshWithin21Days).
 *   5. Job location is explicitly in Delhi NCR (isJobInDelhiNcr).
 *
 * Drives BOTH:
 *   - Currently Hiring badge / hiringRoleCount / hiringRoles
 *   - Open Positions list (/api/map/startups/[slug]/jobs)
 */
export async function getEligibleStartupHiringJobs(
  startup: {
    id?: string;
    name: string;
    latitude?: number | null;
    longitude?: number | null;
    city?: string | null;
    area?: string | null;
    location?: string | null;
  },
  options?: GetEligibleStartupHiringJobsOptions
): Promise<EligibleStartupHiringResult> {
  if (!startup?.name) {
    return {
      currentlyHiring: false,
      hiringRoleCount: 0,
      hiringRoles: [],
      totalCount: 0,
      jobs: [],
    };
  }

  // 1. Startup location check: Startup must be in Delhi NCR
  if (!isStartupInDelhiNcr(startup)) {
    return {
      currentlyHiring: false,
      hiringRoleCount: 0,
      hiringRoles: [],
      totalCount: 0,
      jobs: [],
    };
  }

  // 2. Query candidates using activeJobClause + company OR conditions
  const activeJobClause = getStartupRadarActiveJobWhereClause();
  const rawTrimmed = startup.name.trim();
  const rawLower = startup.name.toLowerCase().trim();
  const norm = normalizeCompanyName(startup.name);
  const tokens = norm.split(" ").filter((t) => t.length >= 3);

  const orConditions: any[] = [
    { company: { equals: rawTrimmed, mode: "insensitive" as const } },
    { company: { contains: rawTrimmed, mode: "insensitive" as const } },
  ];

  if (norm) {
    orConditions.push({ normalizedCompany: { in: [norm, rawLower] } });
    orConditions.push({ company: { contains: norm, mode: "insensitive" as const } });
    orConditions.push({ normalizedCompany: { contains: norm, mode: "insensitive" as const } });
  }

  for (const token of tokens.slice(0, 3)) {
    orConditions.push({ company: { contains: token, mode: "insensitive" as const } });
    orConditions.push({ normalizedCompany: { contains: token, mode: "insensitive" as const } });
  }

  const candidateJobs = await prisma.job.findMany({
    where: {
      AND: [activeJobClause, { OR: orConditions }],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MAX_CANDIDATE_JOBS,
    select: {
      id: true,
      title: true,
      company: true,
      normalizedCompany: true,
      companyLogo: true,
      companyColor: true,
      location: true,
      locationType: true,
      experience: true,
      experienceLevel: true,
      type: true,
      skills: true,
      postedAt: true,
      postedAtDate: true,
      createdAt: true,
      category: true,
      source: true,
      applyUrl: true,
      sourceId: true,
      sourceUrl: true,
      city: true,
      country: true,
      isRemote: true,
      salary: true,
      salaryMin: true,
      salaryMax: true,
      salaryCurrency: true,
      salaryPeriod: true,
      isActive: true,
      expiresAt: true,
    },
  });

  // 3. Filter candidate jobs through canonical evaluation rules
  const eligibleJobs = candidateJobs.filter((job) => {
    if (!isJobCurrentlyActive(job)) return false;
    if (!isJobFreshWithin21Days(job)) return false;
    if (!isJobInDelhiNcr(job)) return false;
    if (!doesJobBelongToStartup(job, startup)) return false;
    return true;
  });

  const totalCount = eligibleJobs.length;
  const currentlyHiring = totalCount > 0;
  const hiringRoleCount = totalCount;
  const hiringRoles = eligibleJobs.slice(0, MAX_HIRING_ROLES_PER_STARTUP).map(formatHiringRoleSummary);

  const page = options?.page ? Math.max(1, options.page) : 1;
  const limit = options?.limit ? Math.min(50, Math.max(1, options.limit)) : 20;

  const paginatedJobs = options?.fullDetails
    ? eligibleJobs.slice((page - 1) * limit, page * limit)
    : hiringRoles.slice((page - 1) * limit, page * limit);

  return {
    currentlyHiring,
    hiringRoleCount,
    hiringRoles,
    totalCount,
    jobs: paginatedJobs,
  };
}

