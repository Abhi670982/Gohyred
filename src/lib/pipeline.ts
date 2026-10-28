import { prisma } from "./prisma";
import { JobSourceCategory, JobType } from "@prisma/client";
import { classifySourceCategory } from "./source-category";
import { JobSource } from "./adapters/types";
import { WellfoundAdapter } from "./adapters/wellfound";
import { CareersAdapter } from "./adapters/careers";
import { AggregatorAdapter } from "./adapters/aggregator";
import { extractSkillsFromDB } from "./skills";
import { calculateRelevanceScore } from "./relevance";
import { extractNormalizedSkills, BROAD_TECH_ROLE_TITLES } from "./skills-extractor";
import { calculateCandidateSuitability } from "./candidate-suitability";
import { buildCanonicalFingerprint, buildJobIdentity, buildSourceJobKey, dedupeDbJobs } from "./job-identity";
import { saveCrawlerCheckpoint } from "./crawler-checkpoint";
import { reconcileSourceJobs, reconcileCareersByCompany, selectCompanyReconcileTargets } from "./job-reconciliation";
import type { CompanyCrawlerCompanyRunInfo } from "./company-crawler/live-status";
import { identityColumnsAvailable } from "./identity-support";
import { computeFeatured } from "./featured-detect";
import { classifyJobDepartment } from "./departments";
import { classifyEmploymentType } from "./utils/classifyEmploymentType";
import {
  calculateQueryRelevance,
  calculateFinalRelevance,
  ParsedQueryIntent,
  parseQueryIntent,
} from "./taxonomy";
import { getOrSetCache } from "./server-cache";
import { ACTIVE_CAREERS_COUNT_CACHE_KEY } from "./jobs-cache";

/** TTL for the shared active careers count (see the guard at the count call). */
const CAREERS_COUNT_TTL_SECONDS = 300;
import type { CrawlerRunFinalizer } from "./crawler-orchestrator/run-finalizer";


// Helper to clean HTML from descriptions
export function stripHtml(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Helper to determine company color
export function getCompanyColor(source: JobSource): string {
  switch (source) {
    case "wellfound":
      return "#0a85ea";
    case "careers":
      return "#14b8a6";
    case "aggregator":
      return "#ec4899";
    default:
      return "#6366f1";
  }
}

// Convert a Date to a human-readable relative string like "2 hours ago"
export function toRelativeTimeString(date: Date | null | undefined): string {
  if (!date) return "Recently listed";
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHrs = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins} minute${diffMins > 1 ? "s" : ""} ago`;
  if (diffHrs < 24) return `${diffHrs} hour${diffHrs > 1 ? "s" : ""} ago`;
  if (diffDays < 30) return `${diffDays} day${diffDays > 1 ? "s" : ""} ago`;
  const diffMonths = Math.floor(diffDays / 30);
  return `${diffMonths} month${diffMonths > 1 ? "s" : ""} ago`;
}

export const DEFAULT_RESULT_TARGET = 20;
export const MAX_RESULT_TARGET = 50;
export const MAX_AGE_HOURS = 168; // 7 days (168h)

/**
 * Emergency safety guard: maximum number of jobs returned by any single
 * unpaginated query. Prevents multi-megabyte Supabase egress when queries
 * load ALL active jobs into memory for relevance scoring.
 *
 * Set to 2000 — enough for accurate scoring while capping egress.
 * Queries that truly need all rows (e.g. global dedup) should still
 * respect this limit for production safety.
 */
export const MAX_SAFE_QUERY_LIMIT = 2000;

/**
 * Company-career page crawls rarely tag jobs with skills (most rows have empty
 * skills arrays and one-line descriptions), so the explicit skill matcher finds
 * very few matches there. As a fallback, a job whose TITLE names a broad tech
 * role is treated as a related opportunity and given a low "related role" score
 * so engineering roles rank above unrelated jobs (finance/sales/support) that
 * scored 0%. Real explicit matches always outrank the fallback.
 */
export function techRoleFallbackScore(
  title: string | null | undefined,
  hasUserSkills: boolean
): number {
  if (!hasUserSkills || !title) return 0;
  const t = title.toLowerCase();
  return BROAD_TECH_ROLE_TITLES.some((role) => t.includes(role)) ? 30 : 0;
}

// Columns needed to render/map a job in the UI. descriptionHtml was removed
// from the schema (raw HTML was never consumed by the frontend, and fetching
// it for thousands of jobs (Match My Skills ranks EVERY job) dominated latency).
// Optimized to exclude responsibilities and benefits which are never consumed in lists or scoring.
export const JOB_LIST_SELECT = {
  id: true, title: true, company: true, companyLogo: true, companyColor: true,
  location: true, locationType: true, salary: true, salaryMin: true, salaryMax: true,
  experience: true, experienceLevel: true, type: true, skills: true, matchScore: true,
  matchedSkill: true, postedAt: true, postedAtDate: true, description: true,
  requirements: true, applicants: true, featured: true, category: true, source: true,
  sourceCategory: true, applyUrl: true, sourceId: true, sourceUrl: true, city: true,
  country: true, isRemote: true, jobType: true, salaryCurrency: true,
  salaryPeriod: true, expiresAt: true, fetchedAt: true, dedupeHash: true,
  isActive: true, createdAt: true, updatedAt: true,
} as const;

// Lightweight projection for lists — excludes large blob fields
// (responsibilities, benefits) that are never consumed by
// the frontend or scoring. Retains description + requirements for server-side
// suitability scoring.
export const LIGHT_JOB_LIST_SELECT = {
  id: true, title: true, company: true, companyLogo: true, companyColor: true,
  location: true, locationType: true, salary: true, salaryMin: true, salaryMax: true,
  experience: true, experienceLevel: true, type: true, skills: true, matchScore: true,
  matchedSkill: true, postedAt: true, postedAtDate: true, applicants: true,
  featured: true, category: true, source: true, sourceCategory: true, applyUrl: true,
  sourceId: true, sourceUrl: true, city: true, country: true, isRemote: true,
  jobType: true, salaryCurrency: true, salaryPeriod: true, expiresAt: true,
  fetchedAt: true, dedupeHash: true, isActive: true, createdAt: true, updatedAt: true,
  description: true, requirements: true,
} as const;

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

// ─── Crawler identity-lookup projections (read amplification guard) ──────────
// The crawler identity lookup runs ONCE PER CRAWLED JOB (26,110 executions in
// the 91-day pg_stat_statements window). Without a `select`, Prisma emits
// `SELECT job.<all 47 columns>`, which detoasts `description` (~4.8 kB avg) for
// every single candidate — ~130 MB of DB egress and 88 s of DB time for data
// that is then compared field-by-field against 5-7 values.
//
// These projections are the exact set of columns the two identity-lookup call
// sites actually read (see hasChanges / updateData below). Keep them in sync if
// those blocks change.
const CAREERS_IDENTITY_LOOKUP_SELECT = {
  id: true,
  applyUrl: true,
  sourceUrl: true,
  postedAtDate: true,
  description: true,
  department: true,
  isActive: true,
} as const;

const PORTAL_IDENTITY_LOOKUP_SELECT = {
  id: true,
  applyUrl: true,
  sourceUrl: true,
  postedAtDate: true,
  isActive: true,
} as const;

function sanitizeApplyUrl(url: string | null | undefined, source: string): string | null {
  if (!url) return null;
  const cleaned = url.trim();
  const lower = cleaned.toLowerCase();
  if (
    lower.includes("google.com/search") ||
    lower.includes("google.co.in/search") ||
    lower.includes("google.com/jobs") ||
    lower.includes("google.co.in/jobs") ||
    lower.includes("ibp=htl")
  ) {
    if (source === "linkedin") return "https://www.linkedin.com/jobs";
    if (source === "indeed") return "https://www.indeed.com";
    if (source === "naukri") return "https://www.naukri.com";
    if (source === "internshala") return "https://internshala.com/internships";
    if (source === "foundit") return "https://www.foundit.in";
    return null;
  }
  return cleaned;
}

/**
 * Shared Careers Query Service — Single Source of Truth for Company Careers retrieval.
 * Computes dynamic user-specific relevance scoring, supports broad technical title fallbacks,
 * enforces strict 168-hour rolling freshness, and orders results strictly by postedAtDate DESC.
 */
export async function queryCareersJobs(params: {
  userSkills?: string[];
  userExperienceYears?: number;
  page?: number;
  limit?: number;
  /**
   * 'latest'    → pure postedAtDate DESC (null dates last), no tier influence.
   *               Used when the user has Sort: Latest selected.
   * 'relevance' → Candidate suitability DESC → postedAtDate DESC → matchScore DESC → id DESC.
   *               Used when the user has Sort: Relevance selected (Match My Skills).
   * 'oldest'    → pure postedAtDate ASC (oldest dates first), for testing purposes.
   * Defaults to 'latest' to be safe — callers must explicitly opt into 'relevance'.
   */
  sortMode?: 'latest' | 'relevance' | 'oldest';
  q?: string;
  location?: string;
  jobType?: string;
  experienceLevel?: string;
  locationType?: string;
  remote?: boolean;
  datePosted?: string;
  postedAfter?: string;
  parsedIntent?: ParsedQueryIntent | null;
}): Promise<{
  jobs: any[];
  totalFound: number;
  totalPages: number;
  page: number;
  limit: number;
  expandedBuckets: number;
  newestJobAt: Date | null;
  oldestJobAt: Date | null;
}> {
  const userSkills = params.userSkills || [];
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(Math.max(1, params.limit || DEFAULT_RESULT_TARGET), MAX_RESULT_TARGET);
  const sortMode = params.sortMode ?? 'latest';
  const effectiveIntent = params.parsedIntent ?? (params.q ? parseQueryIntent(params.q) : null);

  const { getActiveJobWhereClause } = await import("./job-freshness");

  // Extract canonical normalized user skills
  const normalizedUserSkills = userSkills.length > 0
    ? extractNormalizedSkills(userSkills.join(" "))
    : [];

  const baseWhere = getActiveJobWhereClause({
    AND: [
      { source: "careers" },
      // Strict category allowlist — a portal job must NEVER appear here, even
      // if it was mislabeled with source='careers'. Legacy rows with NULL
      // sourceCategory are included because their source is unambiguous.
      {
        OR: [
          { sourceCategory: null },
          { sourceCategory: JobSourceCategory.COMPANY_CAREER },
        ],
      },
    ],
  });

  if (sortMode === 'latest' || sortMode === 'oldest') {
    // DB-LOAD GUARD (2026-09-29 audit, finding RC-7): `prisma.job.count` on
    // this branch has NO index-only path — EXPLAIN (plain) shows
    // `Aggregate -> Seq Scan on jobs` over the whole active set. It was
    // uncached on a PUBLIC endpoint, which produced 566 executions in the
    // 91-day pg_stat_statements window at a 0.6-1.2 s mean (510 s of DB time
    // for a single number).
    //
    // `baseWhere` is CONSTANT for this branch (no user search terms), so the
    // result only changes when the crawler does. A 5-minute shared cache with
    // single-flight collapses that to at most ~12 COUNTs/hour while returning
    // the exact same number and the exact same totalPages contract. The value
    // is deliberately NOT taken from getGlobalJobCounts(): that helper counts a
    // different predicate (it ORs sourceCategory regardless of `source` and
    // skips the expiresAt gate), so substituting it would silently change
    // `totalFound`.
    const [totalFound, dbJobs] = await Promise.all([
      getOrSetCache<number>(ACTIVE_CAREERS_COUNT_CACHE_KEY, CAREERS_COUNT_TTL_SECONDS, () =>
        prisma.job.count({ where: baseWhere })
      ),
      prisma.job.findMany({
        where: baseWhere,
        select: LIGHT_JOB_LIST_SELECT,
        orderBy: sortMode === 'latest'
          ? [{ postedAtDate: { sort: "desc", nulls: "last" } }, { id: "desc" }]
          : [{ postedAtDate: { sort: "asc", nulls: "last" } }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    // dedupeHash has a unique constraint so paginated results from take:limit
    // should never contain duplicates — dedupeDbJobs is lightweight but
    // unnecessary here; skip it for speed.
    const pageJobs = dbJobs;

    // Calculate suitability & relevance scores for this page's jobs only.
    const scoredPageJobs = pageJobs.map((job) => {
      const suitability = calculateCandidateSuitability(
        {
          title: job.title,
          company: job.company,
          skills: job.skills,
          description: job.description,
          requirements: job.requirements,
          postedAtDate: job.postedAtDate,
        },
        {
          userSkills: normalizedUserSkills,
          userExperienceYears: params.userExperienceYears,
        }
      );

      const queryRel = calculateQueryRelevance(job, effectiveIntent);
      const finalRel = calculateFinalRelevance(queryRel, suitability.suitabilityScore);

      return {
        ...job,
        matchScore: finalRel.finalScore,
        userMatchScore: finalRel.finalScore,
        suitabilityScore: suitability.suitabilityScore,
        rankingMetadata: suitability.metadata,
      };
    });

    const totalPages = Math.ceil(totalFound / limit) || 1;
    const now2 = Date.now();
    let expandedBuckets2 = 0;
    if (scoredPageJobs.length > 0) {
      const oldest = scoredPageJobs[scoredPageJobs.length - 1];
      const oldestCandidateDate = oldest.postedAtDate ? new Date(oldest.postedAtDate).getTime() : now2;
      const ageMs2 = now2 - oldestCandidateDate;
      expandedBuckets2 = Math.min(7, Math.max(1, Math.ceil(ageMs2 / (24 * 60 * 60 * 1000))));
    }

    return {
      jobs: scoredPageJobs,
      totalFound,
      totalPages,
      page,
      limit,
      expandedBuckets: expandedBuckets2,
      newestJobAt: scoredPageJobs[0]?.postedAtDate ?? null,
      oldestJobAt: scoredPageJobs[scoredPageJobs.length - 1]?.postedAtDate ?? null,
    };
  }

  // For 'relevance' mode we fetch ALL active careers jobs and sort purely by relevance tier in memory.
  // Safety guard: cap at MAX_SAFE_QUERY_LIMIT to prevent multi-megabyte egress.
  const candidateJobs = await prisma.job.findMany({
    where: baseWhere,
    select: JOB_LIST_SELECT,
    orderBy: [{ postedAtDate: { sort: "desc", nulls: "last" } }, { id: "desc" }],
    take: MAX_SAFE_QUERY_LIMIT,
  });

  // Server-side global dedup: even if a stray duplicate row existed in the DB,
  // one card per canonical fingerprint is guaranteed before scoring/pagination.
  const { unique: dedupedCandidates } = dedupeDbJobs(candidateJobs);

  // Calculate dynamic query-aware relevance score + user profile suitability
  const scoredCandidates = dedupedCandidates.map((job) => {
    const suitability = calculateCandidateSuitability(
      {
        title: job.title,
        company: job.company,
        skills: job.skills,
        description: job.description,
        requirements: job.requirements,
        postedAtDate: job.postedAtDate,
      },
      {
        userSkills: normalizedUserSkills,
        userExperienceYears: params.userExperienceYears,
      }
    );

    const queryRel = calculateQueryRelevance(job, effectiveIntent);
    const finalRel = calculateFinalRelevance(queryRel, suitability.suitabilityScore);

    return {
      ...job,
      matchScore: finalRel.finalScore,
      userMatchScore: finalRel.finalScore,
      suitabilityScore: suitability.suitabilityScore,
      rankingMetadata: suitability.metadata,
    };
  });



  // --------------------------------------------------------------------------
  // Sort Mode: 'relevance' (default for skill matching)
  // EVERY job in the section is a candidate — no eligibility filter, so even
  // low/0% matches are included and ranked. Deterministic Ordering:
  // skill match % DESC → suitability DESC → postedAtDate DESC → id DESC
  // (best skill matches first; 0% matches sink to the bottom, still included).
  // --------------------------------------------------------------------------
  const relevantCandidates = scoredCandidates;

  relevantCandidates.sort((a, b) => {
    if (b.userMatchScore !== a.userMatchScore) {
      return b.userMatchScore - a.userMatchScore;
    }

    if (b.suitabilityScore !== a.suitabilityScore) {
      return b.suitabilityScore - a.suitabilityScore;
    }

    const aDate = a.postedAtDate ? new Date(a.postedAtDate).getTime() : 0;
    const bDate = b.postedAtDate ? new Date(b.postedAtDate).getTime() : 0;
    if (bDate !== aDate) {
      return bDate - aDate;
    }

    return b.id.localeCompare(a.id);
  });

  const totalFound = relevantCandidates.length;
  const totalPages = Math.ceil(totalFound / limit) || 1;
  const offset = (page - 1) * limit;
  const pageJobs = relevantCandidates.slice(offset, offset + limit);

  // Calculate expanded daily buckets
  const now = Date.now();
  let expandedBuckets = 0;
  if (relevantCandidates.length > 0) {
    const oldestCandidateDate = new Date(relevantCandidates[relevantCandidates.length - 1].postedAtDate || now).getTime();
    const ageMs = now - oldestCandidateDate;
    expandedBuckets = Math.min(7, Math.max(1, Math.ceil(ageMs / (24 * 60 * 60 * 1000))));
  }

  return {
    jobs: pageJobs,
    totalFound,
    totalPages,
    page,
    limit,
    expandedBuckets,
    newestJobAt: pageJobs[0]?.postedAtDate ?? null,
    oldestJobAt: pageJobs[pageJobs.length - 1]?.postedAtDate ?? null,
  };
}

/**
 * Progressively queries active DB jobs matching user skills across 24h buckets (up to 7 days = 168h).
 * Decoupled from crawling: stops as soon as targetLimit (default 20, max 50) unique relevant jobs are found.
 */
export async function queryUserJobs(
  skills: string[],
  sourceFilter: string = "careers",
  targetLimit: number = DEFAULT_RESULT_TARGET
): Promise<{ jobs: any[]; totalFound: number; expandedBuckets: number }> {
  if (sourceFilter === "careers") {
    const res = await queryCareersJobs({ userSkills: skills, page: 1, limit: targetLimit });
    return {
      jobs: res.jobs,
      totalFound: res.totalFound,
      expandedBuckets: res.expandedBuckets,
    };
  }

  const limit = Math.min(Math.max(1, targetLimit), MAX_RESULT_TARGET);
  const now = new Date();
  const lowerSkills = skills.map(s => s.toLowerCase().trim()).filter(Boolean);

  const matchedJobMap = new Map<string, any>();
  let expandedBuckets = 0;

  for (let day = 0; day < 7; day++) {
    expandedBuckets = day + 1;
    const bucketStart = new Date(now.getTime() - (day + 1) * 24 * 60 * 60 * 1000);
    const bucketEnd = new Date(now.getTime() - day * 24 * 60 * 60 * 1000);

    const bucketJobs = await prisma.job.findMany({
      where: {
        source: sourceFilter,
        isActive: true,
        postedAtDate: {
          gte: bucketStart,
          lt: bucketEnd
        },
        ...(lowerSkills.length > 0 ? {
          skills: {
            hasSome: lowerSkills
          }
        } : {})
      },
      orderBy: { postedAtDate: "desc" },
      take: limit * 2
    });

    for (const j of bucketJobs) {
      if (!matchedJobMap.has(j.id)) {
        matchedJobMap.set(j.id, j);
      }
    }

    if (matchedJobMap.size >= limit) {
      break;
    }
  }

  const finalJobs = Array.from(matchedJobMap.values()).slice(0, limit);
  return {
    jobs: finalJobs,
    totalFound: finalJobs.length,
    expandedBuckets
  };
}

// Fetch and process jobs for a specific source
export async function runSourceSync(
  source: JobSource,
  keywords: string[],
  options: { finalizer?: CrawlerRunFinalizer | null } = {}
): Promise<{ success: boolean; count: number; addedJobs?: number; updatedJobs?: number; skippedJobs?: number; newJobs?: any[]; metrics?: any; error?: string }> {
  const runFinalizer = options.finalizer ?? null;
  try {
    console.log(`[Pipeline] Starting sync for source: ${source}`);
    const startTime = Date.now();

    let adapter;
    switch (source) {
      case "wellfound":
        adapter = new WellfoundAdapter();
        break;
      case "careers":
        adapter = new CareersAdapter();
        break;
      case "aggregator":
        adapter = new AggregatorAdapter();
        break;
      default:
        throw new Error(`Unknown source: ${source}`);
    }

    const genericSkills = new Set([
      "git",
      "github",
      "gitlab",
      "bitbucket",
      "html",
      "html5",
      "css",
      "css3",
      "agile",
      "scrum",
      "kanban",
      "jira",
      "communication",
      "teamwork",
      "rest api",
      "rest apis",
      "restful api",
      "restful apis",
      "websockets",
      "websocket",
      "unit testing",
      "jest",
      "mocha",
      "chai",
      "cypress",
      "figma",
      "ui/ux design",
      "user interface",
      "user experience",
      "product design",
    ]);

    // RULE 2: Skills from DB are preferred; fall back to provided keywords
    const dbSkills = await extractSkillsFromDB().catch((err: unknown) => {
      const errorMessage = err instanceof Error ? err.message : "Extract skills failed";
      console.warn(`[Pipeline] extractSkillsFromDB failed:`, errorMessage);
      return [] as string[];
    });

    const activeKeywords = dbSkills.length > 0 ? dbSkills : keywords;

    const filteredKeywords = activeKeywords
      .map((k) => k.trim())
      .filter((k) => k.length > 0 && !genericSkills.has(k.toLowerCase()));

    const keywordsToSearch =
      filteredKeywords.length > 0
        ? filteredKeywords.slice(0, 10)
        : activeKeywords.slice(0, 5);

    console.log(`[Pipeline] Keywords selected for ${source} sync:`, keywordsToSearch);

    let successCount = 0;
    let jobsAdded = 0;
    let jobsUpdated = 0;
    let jobsReactivated = 0;
    let jobsUnchanged = 0;
    let retentionDeactivated = 0;
    const rejectedNoDate = 0;
    let rejectedTooOld = 0;
    const rejectedNoSkill = 0;
    // Careers jobs missing mandatory identity fields (title/company) are rejected
    // BEFORE any DB write but still counted — nothing silently passes through.
    let rejectedByValidation = 0;
    // Lost the create() race on a unique constraint (dedupeHash/sourceJobKey/
    // fingerprint already present). The row is revived instead of double-counted.
    let fingerprintConflicts = 0;
    let rawFetchedCount = 0;
    let indiaEligibleCount = 0;
    let normalizedCount = 0;
    let freshWithin168hCount = 0;
    let duplicatesRemovedCount = 0;
    const newJobsList: any[] = [];
    const changedJobsList: any[] = [];
    // Stable source identities seen in this run — used for reconciliation.
    const seenSourceJobKeys = new Set<string>();
    // Same identities bucketed PER COMPANY (careers) — enables per-company
    // reconciliation so one failed board cannot block the rest.
    const seenSourceJobKeysByCompany = new Map<string, Set<string>>();
    // Per-company metrics from CareersAdapter (surfaced for run telemetry).
    let careersCompanyMetrics: any = null;

    if (source === "careers") {
      let allRawJobs: any[] = [];
      try {
        console.log(`[Pipeline] Executing ONE single shared board acquisition for ${source}...`);
        allRawJobs = await adapter.fetchJobs({
          keywords: keywordsToSearch,
          location: "Worldwide",
          page: 1,
        });
      } catch (err: any) {
        console.error(`[Pipeline] Fetch failed for ${source}:`, err.message);
      }

      rawFetchedCount = allRawJobs.length;
      indiaEligibleCount = allRawJobs.length;

      console.log(`[Pipeline] Total raw careers jobs acquired in single pass: ${rawFetchedCount}`);

      // Surface per-company crawl metrics (success/failed/empty/backoff) so the
      // run-level telemetry (service.ts) and reconcile gating can use them.
      try {
        careersCompanyMetrics = (adapter as any)?.getCompanyMetrics?.() || null;
      } catch {
        careersCompanyMetrics = null;
      }

      // Normalize all fetched jobs in memory and deduplicate in-memory hash collisions
      const seenHashesInCrawl = new Set<string>();
      const mappedJobs: { raw: any; unified: any }[] = [];

      for (const raw of allRawJobs) {
        try {
          const unified = adapter.mapToUnified(raw);
          if (seenHashesInCrawl.has(unified.dedupeHash)) {
            duplicatesRemovedCount++;
            continue;
          }
          seenHashesInCrawl.add(unified.dedupeHash);
          mappedJobs.push({ raw, unified });
        } catch (err: any) {
          console.error(`[Pipeline] Mapping failed for raw career job:`, err.message);
        }
      }

      normalizedCount = mappedJobs.length;

      // Progressive loop over 30 daily windows
      const requestNow = new Date();
      const relevantJobKeys = new Set<string>();

      for (let day = 0; day < 30; day++) {
        const crawlFrom = new Date(requestNow.getTime() - (day + 1) * 24 * 60 * 60 * 1000);
        const crawlTo = new Date(requestNow.getTime() - day * 24 * 60 * 60 * 1000);

        // Filter jobs belonging to this day's window (or un-dated jobs processed in Day 1)
        const dailyJobs = mappedJobs.filter(item => {
          const jobDate = item.unified.postedAt ? new Date(item.unified.postedAt) : null;
          if (!jobDate || isNaN(jobDate.getTime())) {
            return day === 0;
          }
          return jobDate >= crawlFrom && jobDate < crawlTo;
        });

        console.log(`[Pipeline] Careers processing - Day ${day + 1}: ${crawlFrom.toISOString()} to ${crawlTo.toISOString()} -> found ${dailyJobs.length} jobs`);

        for (const item of dailyJobs) {
          try {
            const { unified } = item;

            // Mandatory identity gate: a careers row without title AND company
            // is unusable in the UI and in reconciliation — reject early and
            // count it instead of letting it through to a DB write.
            if (!unified || !unified.title || !unified.company) {
              rejectedByValidation++;
              continue;
            }

            unified.applyUrl = sanitizeApplyUrl(unified.applyUrl, source);
            unified.sourceUrl = sanitizeApplyUrl(unified.sourceUrl, source) || "";

            // Record stable source identity for reconciliation (global +
            // per-company bucket for careers).
            const sourceKey = buildSourceJobKey(source, unified.sourceJobId || unified.sourceId);
            if (sourceKey) {
              seenSourceJobKeys.add(sourceKey);
              const companyName = typeof unified.company === "string" ? unified.company.trim() : "";
              if (companyName) {
                let bucket = seenSourceJobKeysByCompany.get(companyName);
                if (!bucket) {
                  bucket = new Set<string>();
                  seenSourceJobKeysByCompany.set(companyName, bucket);
                }
                bucket.add(sourceKey);
              }
            }

            if (!unified.dedupeHash) {
              throw new Error("Missing dedupeHash from adapter mapping");
            }

            const hasValidPostedAt = Boolean(unified.postedAt && !isNaN(new Date(unified.postedAt).getTime()));
            const jobDate: Date | null = hasValidPostedAt ? new Date(unified.postedAt!) : null;

            if (jobDate && (Date.now() - jobDate.getTime() > THIRTY_DAYS_MS)) {
              rejectedTooOld++;
              continue;
            }

            freshWithin168hCount++;

            const calculatedScore = calculateRelevanceScore(
              {
                title: unified.title,
                skills: unified.skills,
                description: unified.description,
                requirements: unified.requirements,
              },
              keywordsToSearch
            );

            const matchedSkill = unified.skills?.[0] || null;

            const classified = classifySourceCategory(source);

            try {
              // Canonical fingerprint is the identity key — the same posting from
              // any provider/URL resolves to one row (prevents duplicate inserts).
              const fingerprint = buildCanonicalFingerprint({
                company: unified.company,
                title: unified.title,
                location: unified.location,
                employmentType: unified.jobType,
              });
              // Multi-level identity: LEVEL 1 (source+sourceId) + LEVEL 2 (URL)
              const identity = buildJobIdentity({
                source,
                sourceJobId: unified.sourceJobId || unified.sourceId,
                sourceUrl: unified.sourceUrl,
                applyUrl: unified.applyUrl,
                company: unified.company,
                title: unified.title,
                location: unified.location,
                employmentType: unified.jobType,
              });
              const existingJob = await prisma.job.findFirst({
                where: identity.sourceJobKey && (await identityColumnsAvailable())
                  ? { sourceJobKey: identity.sourceJobKey }
                  : { fingerprint },
                orderBy: [{ isActive: "desc" }, { fetchedAt: "desc" }],
                select: CAREERS_IDENTITY_LOOKUP_SELECT,
              });

              if (existingJob) {
                const targetApplyUrl = unified.applyUrl || existingJob.applyUrl;
                const targetSourceUrl = identity.canonicalUrl || unified.sourceUrl || existingJob.sourceUrl;
                // REAL source posting date: never crawl time. Preserve the
                // existing date when the new crawl carries none.
                const targetPostedAtDate = jobDate || existingJob.postedAtDate;

                const hasChanges =
                  existingJob.applyUrl !== targetApplyUrl ||
                  existingJob.sourceUrl !== targetSourceUrl ||
                  existingJob.postedAtDate?.getTime() !== (targetPostedAtDate ? targetPostedAtDate.getTime() : undefined) ||
                  (existingJob.description || "") !== (unified.description || existingJob.description || "");

                const updateData: any = {
                  fetchedAt: new Date(),
                  applyUrl: targetApplyUrl,
                  sourceUrl: targetSourceUrl,
                  sourceCategory: classified.category,
                  sourceProvider: classified.provider,
                  matchScore: calculatedScore,
                  matchedSkill,
                  fingerprint,
                  isActive: true,
                  // Backfill department on re-crawl if currently null
                  department: existingJob.department || classifyJobDepartment(unified.title, unified.skills, unified.category),
                };

                // Identity columns are written only when the migration is applied.
                if (await identityColumnsAvailable()) {
                  updateData.sourceJobKey = identity.sourceJobKey;
                  updateData.canonicalUrlKey = identity.canonicalUrlKey;
                }

                if (targetPostedAtDate) {
                  updateData.postedAtDate = targetPostedAtDate; // Retains employer ATS posting date; NEVER crawl time!
                  updateData.postedAt = toRelativeTimeString(targetPostedAtDate);
                }

                if (!hasChanges && existingJob.isActive) {
                  // Known + unchanged → skip (no full-field rewrite). A dateless
                  // job still gets fetchedAt refreshed so it stays visible.
                  if (!existingJob.postedAtDate) {
                    await prisma.job.update({
                      where: { id: existingJob.id },
                      data: { fetchedAt: new Date() },
                    });
                  }
                  jobsUnchanged++;
                  continue;
                }

                await prisma.job.update({
                  where: { id: existingJob.id },
                  data: updateData,
                });

                if (hasChanges) {
                  jobsUpdated++;
                } else {
                  jobsReactivated++;
                }
                changedJobsList.push({
                  id: existingJob.id,
                  company: unified.company,
                  location: unified.location,
                  city: unified.city ?? null,
                  source,
                });

                console.log(
                  `[Pipeline] Updated existing job (${hasChanges ? "modified" : "unchanged"}): ${unified.title} at ${unified.company} (${source})`
                );
              } else {
                const experienceString =
                  unified.experienceLevel === "entry"
                    ? "Entry Level"
                    : unified.experienceLevel === "senior"
                      ? "Senior (5+ yrs)"
                      : unified.experienceLevel === "lead"
                        ? "Lead / Principal"
                        : "Mid Level";

                const salaryString =
                  unified.salaryMin && unified.salaryMax
                    ? `₹${Math.round(unified.salaryMin / 100000)}L – ₹${Math.round(unified.salaryMax / 100000)}L`
                    : "Not disclosed";

                const empClassification = classifyEmploymentType({
                  title: unified.title,
                  rawType: unified.jobType || unified.employmentType,
                  source,
                });
                const pgType = empClassification.prismaType as JobType;
                const pgJobType = empClassification.prismaJobType;

                const newJob = await prisma.job.create({
                  data: {
                    title: unified.title,
                    company: unified.company,
                    normalizedCompany: unified.company.toLowerCase().trim(),
                    companyLogo: unified.companyLogoUrl || unified.company.charAt(0),
                    companyColor: getCompanyColor(source),
                    location: unified.location || "Remote",
                    locationType: unified.isRemote ? "remote" : "onsite",
                    experience: experienceString,
                    experienceLevel: (unified.experienceLevel || "mid") as any,
                    type: pgType as any,
                    jobType: pgJobType,
                    skills: unified.skills,
                    matchScore: calculatedScore,
                    // REAL source posting date — null (dateless) instead of crawl time
                    postedAt: jobDate ? toRelativeTimeString(jobDate) : "Recently listed",
                    postedAtDate: jobDate,
                    description: unified.description,
                    source: source,
                    sourceCategory: classified.category,
                    sourceProvider: classified.provider,
                    sourceId: unified.sourceId,
                    sourceUrl: identity.canonicalUrl || unified.sourceUrl,
                    applyUrl: unified.applyUrl,
                    city: unified.city,
                    country: unified.country,
                    isRemote: unified.isRemote,
                    salaryCurrency: unified.salaryCurrency,
                    salaryPeriod: unified.salaryPeriod,
                    fetchedAt: unified.fetchedAt || new Date(),
                    dedupeHash: unified.dedupeHash,
                    fingerprint,
                    category: unified.category || "General",
                    department: classifyJobDepartment(unified.title, unified.skills, unified.category),
                    featured: false,
                    matchedSkill,
                    isActive: true,
                    ...(await identityColumnsAvailable()
                      ? { sourceJobKey: identity.sourceJobKey, canonicalUrlKey: identity.canonicalUrlKey }
                      : {}),
                  },
                });
                newJobsList.push(newJob);
                jobsAdded++;

                console.log(
                  `[Pipeline] Inserted new job: ${unified.title} at ${unified.company} (${source})`
                );
              }
            } catch (dbErr: any) {
              if (dbErr.code === "P2002") {
                // Create() lost the race: a row with the same unique identity
                // (dedupeHash/sourceJobKey/fingerprint) already exists. The OLD
                // behavior swallowed the error and still ran successCount++,
                // inflating telemetry while the row itself stayed stale. Now we
                // find that row and revive it, then SKIP the success bookkeeping.
                fingerprintConflicts++;
                console.log(
                  `[Pipeline Duplicate Race Suppressed] Job with hash ${unified.dedupeHash} was inserted concurrently — reviving existing row.`
                );
                try {
                  const raceFingerprint = buildCanonicalFingerprint({
                    company: unified.company,
                    title: unified.title,
                    location: unified.location,
                    employmentType: unified.jobType,
                  });
                  const raceIdentity = buildJobIdentity({
                    source,
                    sourceJobId: unified.sourceJobId || unified.sourceId,
                    sourceUrl: unified.sourceUrl,
                    applyUrl: unified.applyUrl,
                    company: unified.company,
                    title: unified.title,
                    location: unified.location,
                    employmentType: unified.jobType,
                  });
                  const existing = await prisma.job.findFirst({
                    where:
                      raceIdentity.sourceJobKey && (await identityColumnsAvailable())
                        ? { sourceJobKey: raceIdentity.sourceJobKey }
                        : {
                            OR: [{ dedupeHash: unified.dedupeHash }, { fingerprint: raceFingerprint }],
                          },
                    orderBy: [{ isActive: "desc" }, { fetchedAt: "desc" }],
                  });
                  if (existing) {
                    await prisma.job.update({
                      where: { id: existing.id },
                      data: { fetchedAt: new Date(), isActive: true },
                    });
                    if (!existing.isActive) jobsReactivated++;
                  }
                } catch (reviveErr: any) {
                  console.warn(`[Pipeline] P2002 revive failed (job safe):`, reviveErr?.message);
                }
                // The row is NOT newly inserted by this run — do not count it
                // as a success or treat it as a freshly-relevant key.
                continue;
              } else {
                throw dbErr;
              }
            }

            successCount++;
            relevantJobKeys.add(unified.dedupeHash);
          } catch (err: any) {
            console.error(`[Pipeline] Job processing failed for careers in window:`, err.message);
          }

        }

        console.log(`[Pipeline] Day ${day + 1} progressive evaluation: processed ${dailyJobs.length} jobs. Total accumulated relevant set size: ${relevantJobKeys.size}`);
      }
    } else {
      const allRawJobs: any[] = [];
      const consolidatedKeywords = keywordsToSearch.length > 0
        ? [keywordsToSearch.join(" OR ")]
        : ["Developer OR Manager OR Designer OR Sales OR Marketing OR HR OR Operations OR Finance OR Executive OR Intern OR Internship"];

      for (const keyword of consolidatedKeywords) {
        try {
          console.log(`[Pipeline] Fetching jobs from ${source} for keyword: "${keyword}"`);
          const rawJobs = await adapter.fetchJobs({
            keywords: [keyword],
            location: "Worldwide",
            page: 1,
          });
          console.log(
            `[Pipeline] Got ${rawJobs.length} raw jobs for "${keyword}" from ${source}`
          );

          const taggedJobs = rawJobs.map((rj: any) => ({
            ...rj,
            _matchedSkill: keyword.toLowerCase(),
          }));
          allRawJobs.push(...taggedJobs);
        } catch (err: any) {
          console.error(
            `[Pipeline] Fetch failed for ${source} keyword "${keyword}":`,
            err.message
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 2500));
      }

      console.log(
        `[Pipeline] Total aggregated raw jobs from ${source} for all keywords: ${allRawJobs.length}`
      );

      for (const raw of allRawJobs) {
        try {
          const unified = adapter.mapToUnified(raw);
          unified.applyUrl = sanitizeApplyUrl(unified.applyUrl, source);
          unified.sourceUrl = sanitizeApplyUrl(unified.sourceUrl, source) || "";
          const matchedSkill: string | null = raw._matchedSkill || null;

          // Record stable source identity for reconciliation.
          const sourceKey = buildSourceJobKey(source, unified.sourceJobId || unified.sourceId);
          if (sourceKey) seenSourceJobKeys.add(sourceKey);

          if (!unified.dedupeHash) {
            throw new Error("Missing dedupeHash from adapter mapping");
          }

          // RULE 1: Parse the REAL posting date. When the source provides none,
          // jobDate stays NULL (dateless) — crawl time is NEVER used as the
          // posting date. Dateless jobs are kept (age cannot be judged).
          let jobDate = unified.postedAt ? new Date(unified.postedAt) : null;
          if (jobDate && isNaN(jobDate.getTime())) {
            jobDate = null;
          }
          if (jobDate) {
            const ageMs = Date.now() - jobDate.getTime();
            if (ageMs > THIRTY_DAYS_MS) {
              rejectedTooOld++;
              continue;
            }
          }



          const fingerprint = buildCanonicalFingerprint({
            company: unified.company,
            title: unified.title,
            location: unified.location,
            employmentType: unified.jobType,
          });
          const identity = buildJobIdentity({
            source,
            sourceJobId: unified.sourceJobId || unified.sourceId,
            sourceUrl: unified.sourceUrl,
            applyUrl: unified.applyUrl,
            company: unified.company,
            title: unified.title,
            location: unified.location,
            employmentType: unified.jobType,
          });
          const existingJob = await prisma.job.findFirst({
            where: identity.sourceJobKey && (await identityColumnsAvailable())
              ? { sourceJobKey: identity.sourceJobKey }
              : { fingerprint },
            orderBy: [{ isActive: "desc" }, { fetchedAt: "desc" }],
            select: PORTAL_IDENTITY_LOOKUP_SELECT,
          });

          if (existingJob) {
            const updateData: any = {
              fetchedAt: new Date(),
              source: source,
              sourceCategory: JobSourceCategory.JOB_PORTAL,
              applyUrl: unified.applyUrl || existingJob.applyUrl,
              sourceUrl: identity.canonicalUrl || unified.sourceUrl || existingJob.sourceUrl,
              matchedSkill,
              fingerprint,
              isActive: true,
            };

            // Identity columns are written only when the migration is applied.
            if (await identityColumnsAvailable()) {
              updateData.sourceJobKey = identity.sourceJobKey;
              updateData.canonicalUrlKey = identity.canonicalUrlKey;
            }
            // REAL source date; preserve existing when new crawl is dateless.
            if (jobDate) {
              updateData.postedAtDate = jobDate;
              updateData.postedAt = toRelativeTimeString(jobDate);
            } else if (!existingJob.postedAtDate) {
              updateData.postedAt = "Recently listed";
            }

            const hasChanges =
              existingJob.applyUrl !== updateData.applyUrl ||
              existingJob.sourceUrl !== updateData.sourceUrl ||
              existingJob.postedAtDate?.getTime() !== (jobDate ? jobDate.getTime() : undefined);

            if (!hasChanges && existingJob.isActive) {
              if (!existingJob.postedAtDate) {
                await prisma.job.update({
                  where: { id: existingJob.id },
                  data: { fetchedAt: new Date() },
                });
              }
              jobsUnchanged++;
              continue;
            }

            await prisma.job.update({
              where: { id: existingJob.id },
              data: updateData,
            });
            jobsUpdated++;
            changedJobsList.push({
              id: existingJob.id,
              company: unified.company,
              location: unified.location,
              city: unified.city ?? null,
              source,
            });
            console.log(
              `[Pipeline] Updated existing job: ${unified.title} at ${unified.company} (${source})`
            );
          } else {
            const experienceString =
              unified.experienceLevel === "entry"
                ? "Entry Level"
                : unified.experienceLevel === "senior"
                  ? "Senior (5+ yrs)"
                  : unified.experienceLevel === "lead"
                    ? "Lead / Principal"
                    : "Mid Level";

            const salaryString =
              unified.salaryMin && unified.salaryMax
                ? `₹${Math.round(unified.salaryMin / 100000)}L – ₹${Math.round(unified.salaryMax / 100000)}L`
                : "Not disclosed";

            let pgType = "full_time";
            if (unified.jobType === "full-time") pgType = "full_time";
            else if (unified.jobType === "part-time") pgType = "part_time";
            else if (
              ["contract", "internship", "freelance"].includes(unified.jobType || "")
            ) {
              pgType = unified.jobType || "full_time";
            }

            const calculatedScore = calculateRelevanceScore(
              {
                title: unified.title,
                skills: unified.skills,
                description: unified.description,
              },
              keywords
            );

            const newJob = await prisma.job.create({
              data: {
                title: unified.title,
                company: unified.company,
                normalizedCompany: unified.company.toLowerCase().trim(),
                companyLogo: unified.companyLogoUrl || unified.company.charAt(0),
                companyColor: getCompanyColor(source),
                location: unified.location || "Remote",
                locationType: unified.isRemote ? "remote" : "onsite",
                experience: experienceString,
                experienceLevel: (unified.experienceLevel || "mid") as any,
                type: pgType as any,
                jobType: unified.jobType,
                skills: unified.skills,
                matchScore: calculatedScore,
                postedAt: jobDate ? toRelativeTimeString(jobDate) : "Recently listed",
                postedAtDate: jobDate,
                description: unified.description,
                source: source,
                sourceCategory: JobSourceCategory.JOB_PORTAL,
                sourceProvider: "crawler",
                sourceId: unified.sourceJobId || unified.sourceId,
                sourceUrl: identity.canonicalUrl || unified.sourceUrl,
                applyUrl: unified.applyUrl,
                city: unified.city,
                country: unified.country,
                isRemote: unified.isRemote,
                salaryCurrency: unified.salaryCurrency,
                salaryPeriod: unified.salaryPeriod,
                fetchedAt: unified.fetchedAt || new Date(),
                dedupeHash: unified.dedupeHash,
                category: unified.category || "General",
                department: classifyJobDepartment(unified.title, unified.skills, unified.category),
                // Deterministic featured flag based on title and company
                featured: computeFeatured(unified.title, unified.company),
                ...(await identityColumnsAvailable()
                  ? { sourceJobKey: identity.sourceJobKey, canonicalUrlKey: identity.canonicalUrlKey }
                  : {}),
              },
            });
            newJobsList.push(newJob);
            jobsAdded++;
            console.log(
              `[Pipeline] Inserted new job: ${unified.title} at ${unified.company} (${source})`
            );
          }

          successCount++;
        } catch (err: any) {
          console.error(
            `[Pipeline] Job normalization failed for ${source}:`,
            err.message
          );
          try {
            await prisma.failedJob.create({
              data: {
                source,
                rawPayload: raw || {},
                errorMsg: err.message || "Failed to normalize job payload",
              },
            });
          } catch (pgErr) {
            console.error("Error creating FailedJob in PG:", pgErr);
          }
        }
      }
    }

    // DB Retention Cleanup: Soft-deactivate jobs older than 60 days for this source
    // Note: 7-day feed visibility is strictly enforced by API query filters (postedAtDate >= now - 168h)
    const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
    const retentionCutoff = new Date(Date.now() - SIXTY_DAYS_MS);
    try {
      const expired = await prisma.job.updateMany({
        where: {
          source,
          postedAtDate: { lt: retentionCutoff },
          isActive: true,
        },
        data: { isActive: false },
      });
      retentionDeactivated = expired.count;
      console.log(
        `[Pipeline] Soft-deactivated ${expired.count} jobs older than 60-day DB retention cutoff for ${source}`
      );
    } catch (pgErr) {
      console.error("Error updating retention jobs in PG:", pgErr);
    }

    // ── SOURCE RECONCILIATION: jobs the source no longer lists ────────────
    // Self-healing: a wrongly-closed job is revived by the next crawl that
    // re-discovers it.
    //
    // CAREERS: PER-COMPANY reconciliation. Each company board is trusted
    // independently — a failed/backoff board is excluded (its jobs are NEVER
    // deactivated) while every reachable board still reconciles in the same
    // pass. This replaces the old global gate that skipped reconciliation for
    // ALL companies when even ONE board failed.
    //
    // OTHER SOURCES: unchanged global reconciliation (single provider).
    let closedJobs = 0;
    const companyRunInfo: Record<string, CompanyCrawlerCompanyRunInfo> = {};
    let companyReconcileSkipped = 0;
    const reconcileWindowStart = new Date(Date.now() - THIRTY_DAYS_MS);

    if (source === "careers") {
      const outcomes = ((adapter as any)?.getCompanyOutcomes?.() || {}) as Record<
        string,
        { outcome: CompanyCrawlerCompanyRunInfo["outcome"]; error?: string | null }
      >;
      const { targets, skipped } = selectCompanyReconcileTargets(outcomes, seenSourceJobKeysByCompany);
      companyReconcileSkipped = Object.keys(skipped).length;

      const reconcileResult = await reconcileCareersByCompany(
        source,
        targets,
        reconcileWindowStart
      );
      closedJobs = reconcileResult.closed;

      for (const [company, info] of Object.entries(outcomes)) {
        const rec = reconcileResult.perCompany[company];
        companyRunInfo[company] = {
          outcome: info.outcome,
          reconciled: Boolean(rec?.reconciled),
          closedJobs: rec?.closed ?? 0,
          error: info.error ?? null,
        };
      }

      if (companyReconcileSkipped > 0) {
        console.warn(
          `[Pipeline] Careers reconciliation skipped ${companyReconcileSkipped} unverified company board(s):`,
          skipped
        );
      }
    } else if (seenSourceJobKeys.size > 0) {
      closedJobs = await reconcileSourceJobs(source, seenSourceJobKeys, reconcileWindowStart);
    }

    // ── SAVE CHECKPOINT (incremental watermark) ────────────────────────────
    try {
      await saveCrawlerCheckpoint(source, {
        source,
        lastSuccessfulCrawlAt: new Date(),
        lastAttemptedCrawlAt: new Date(),
        lastRunStatus: "SUCCESS",
        lastError: null,
        lastErrorCategory: null,
        jobsDiscovered: rawFetchedCount,
        jobsNew: jobsAdded,
        jobsUpdated,
        jobsSkippedKnown: jobsUnchanged,
        duplicatesSkipped: duplicatesRemovedCount,
        jobsClosed: closedJobs,
        jobsFailed: rejectedNoDate + rejectedTooOld + rejectedNoSkill + rejectedByValidation,
        providerRequests: rawFetchedCount,
        lastRunDurationMs: Date.now() - startTime,
      });
    } catch (ckErr: any) {
      console.warn(`[Pipeline] Failed saving checkpoint for ${source}:`, ckErr.message);
    }

    try {
      await prisma.fetchLog.create({
        data: {
          source,
          status: "success",
          jobsFetched: successCount,
          errorMsg: null, // Strictly reserved for errors/failures; null on success
        },
      });
    } catch (pgErr) {
      console.error("Error logging success in PG:", pgErr);
    }

    // ── CACHE INVALIDATION (single logical bump, ONLY on real mutations) ────
    // Bump exactly once per run when DB mutations were actually committed:
    // inserts, updates, reactivations, closed jobs or 60-day soft-deactivations.
    // A no-op crawl (nothing added/updated/closed) performs NO invalidation at
    // all — stale-but-correct entries keep serving HITs instead of repopulating.
    const mutatedAnything =
      jobsAdded > 0 ||
      jobsUpdated > 0 ||
      jobsReactivated > 0 ||
      closedJobs > 0 ||
      retentionDeactivated > 0;
    if (mutatedAnything && runFinalizer) {
      // Defer the single cache bump + enrichment to the run-level finalizer:
      // one version bump for the WHOLE orchestrated run, not per source.
      if (source === "careers") runFinalizer.markCareersMutated();
      else runFinalizer.markPortalMutated(source);
      runFinalizer.markChangedJobs([...newJobsList, ...changedJobsList]);
      runFinalizer.markReconciliationClosed(closedJobs);
      if (retentionDeactivated > 0) runFinalizer.markCountsDirty();
    } else if (mutatedAnything) {
      try {
        const { invalidateJobsCacheAfterMutation } = await import("./jobs-cache");
        await invalidateJobsCacheAfterMutation({
          careers: source === "careers",
          portals: source !== "careers",
        });
        console.log(`[Pipeline] Bumped cache versions after ${source} crawl (${jobsAdded} new, ${jobsUpdated} updated, ${jobsReactivated} reactivated, ${closedJobs} closed, ${retentionDeactivated} retention)`);
      } catch (vErr: any) {
        console.warn(`[Pipeline] Failed bumping cache versions for ${source}:`, vErr.message);
      }
    }

    // ── STARTUP RADAR ENRICHMENT (post-persistence, non-blocking) ────
    // When a run-level finalizer is present, enrichment is deferred so the
    // WHOLE run enriches once over the union of changed jobs. Standalone runs
    // enrich ONLY the jobs that changed this run (inserted + updated), never
    // the full raw batch.
    const changedJobsForEnrichment = [...newJobsList, ...changedJobsList];
    if (changedJobsForEnrichment.length > 0 && !runFinalizer) {
      try {
        const { syncStartupsFromJobBatch } = await import("./startup-radar/batch-enrichment");
        const enrichmentResult = await syncStartupsFromJobBatch(changedJobsForEnrichment);
        if (enrichmentResult.startupsCreated > 0 || enrichmentResult.startupsUpdated > 0) {
          console.log(
            `[Pipeline] Startup Radar enrichment: ${enrichmentResult.startupsCreated} created, ` +
            `${enrichmentResult.startupsUpdated} updated, ${enrichmentResult.enrichmentQueued} queued for location enrichment`
          );
        }
      } catch (enrichErr: any) {
        // NON-FATAL: startup enrichment failure must never lose persisted jobs
        console.warn(`[Pipeline] Startup Radar enrichment failed (jobs are safe):`, enrichErr.message);
      }
    }

    const metrics = {
      rawFetched: rawFetchedCount,
      IndiaEligible: indiaEligibleCount,
      freshWithin168h: freshWithin168hCount,
      normalized: normalizedCount,
      newInserted: jobsAdded,
      existingUpdated: jobsUpdated,
      existingUnchanged: jobsUnchanged,
      existingReactivated: jobsReactivated,
      rejected: rejectedNoDate + rejectedTooOld + rejectedNoSkill,
      rejectedByValidation,
      fingerprintConflicts,
      duplicatesRemoved: duplicatesRemovedCount,
      ...(careersCompanyMetrics
        ? {
            companyAttempted: careersCompanyMetrics.attempted ?? 0,
            companySuccess: careersCompanyMetrics.success ?? 0,
            companyEmpty: careersCompanyMetrics.empty ?? 0,
            companyPartial: careersCompanyMetrics.partial ?? 0,
            companyFailed: careersCompanyMetrics.failed ?? 0,
            companyBackoffSkipped: careersCompanyMetrics.backoffSkipped ?? 0,
            companyReconciled: Object.values(companyRunInfo).filter((c) => c.reconciled).length,
            companyReconcileSkipped,
            jobsClosed: closedJobs,
            companyRunInfo,
          }
        : {}),
    };

    const loggableMetrics: Record<string, any> = { ...(metrics as any) };
    delete loggableMetrics.companyRunInfo;
    console.log(`\n[Pipeline Acquisition Metrics Summary for ${source}]`, loggableMetrics);

    return { 
      success: true, 
      count: successCount,
      addedJobs: jobsAdded,
      updatedJobs: jobsUpdated,
      skippedJobs: rejectedNoDate + rejectedTooOld + rejectedNoSkill,
      newJobs: newJobsList,
      metrics,
    };
  } catch (error: any) {
    console.error(`[Pipeline] Fatal error syncing ${source}:`, error.message);

    const fetchStatus = error.message?.includes("CAPTCHA") ? "captcha" : "failed";
    try {
      await prisma.fetchLog.create({
        data: {
          source,
          status: fetchStatus as any,
          jobsFetched: 0,
          errorMsg: error.message || "Unknown pipeline error",
        },
      });
    } catch (pgErr) {
      console.error("Error logging fetch failure in PG:", pgErr);
    }

    return { success: false, count: 0, addedJobs: 0, updatedJobs: 0, skippedJobs: 0, newJobs: [], error: error.message };
  }
}
