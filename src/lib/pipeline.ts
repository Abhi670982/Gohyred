import { prisma } from "./prisma";
import { classifySourceCategory } from "./source-category";
import { JobSource } from "./adapters/types";
import { WellfoundAdapter } from "./adapters/wellfound";
import { CareersAdapter } from "./adapters/careers";
import { AggregatorAdapter } from "./adapters/aggregator";
import { extractSkillsFromDB } from "./skills";
import { calculateRelevanceScore } from "./relevance";
import { BROAD_TECH_ROLE_TITLES, extractNormalizedSkills } from "./skills-extractor";
import { calculateCandidateSuitability } from "./candidate-suitability";
import { getPriorityRankForCompany } from "./jobs/priorityCompanies";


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

const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;

/**
 * Shared Careers Query Service — Single Source of Truth for Company Careers retrieval.
 * Computes dynamic user-specific relevance scoring, supports broad technical title fallbacks,
 * enforces strict 168-hour rolling freshness, and orders results strictly by priorityRank ASC, postedAtDate DESC.
 */
export async function queryCareersJobs(params: {
  userSkills?: string[];
  userExperienceYears?: number;
  page?: number;
  limit?: number;
  /**
   * 'latest'    → priorityRank ASC → postedAtDate DESC → id DESC.
   *               Used when the user has Sort: Latest selected (Default).
   * 'relevance' → matching determines eligibility, then priorityRank ASC → postedAtDate DESC → matchScore DESC → id DESC.
   *               Used when the user has Sort: Relevance selected (Match My Skills).
   * Defaults to 'latest' to be safe — callers must explicitly opt into 'relevance'.
   */
  sortMode?: 'latest' | 'relevance';
  q?: string;
  location?: string;
  jobType?: string;
  experienceLevel?: string;
  locationType?: string;
  remote?: boolean;
  salaryMin?: number;
  datePosted?: string;
  postedAfter?: string;
  companyFilter?: string;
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
  // Default to 'latest' — callers must explicitly pass 'relevance' to get tier ordering.
  const sortMode = params.sortMode ?? 'latest';

  const { getActiveJobWhereClause } = await import("./job-freshness");

  // Extract canonical normalized user skills
  const normalizedUserSkills = userSkills.length > 0
    ? extractNormalizedSkills(userSkills.join(" "))
    : [];

  const andConditions: any[] = [];

  // 1. Text Search (q)
  if (params.q) {
    const term = params.q.trim();
    if (term) {
      andConditions.push({
        OR: [
          { title: { contains: term, mode: "insensitive" } },
          { company: { contains: term, mode: "insensitive" } },
          { description: { contains: term, mode: "insensitive" } },
        ],
      });
    }
  }

  // 2. Location Search
  if (params.location) {
    const loc = params.location.trim();
    if (loc) {
      andConditions.push({
        OR: [
          { location: { contains: loc, mode: "insensitive" } },
          { city: { contains: loc, mode: "insensitive" } },
          { country: { contains: loc, mode: "insensitive" } },
        ],
      });
    }
  }

  // 3. Canonical Job Type Filter (full-time, part-time, contract, internship, freelance)
  if (params.jobType) {
    const rawTypes = params.jobType.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
    const validCanonicalTypes = ["full-time", "part-time", "contract", "internship", "freelance"];
    const types = rawTypes.filter((t) => validCanonicalTypes.includes(t));

    if (types.length > 0) {
      const enumTypes = types.map((t) => {
        if (t === "full-time") return "full_time";
        if (t === "part-time") return "part_time";
        return t;
      });

      andConditions.push({
        OR: [
          { type: { in: enumTypes as any[] } },
          { jobType: { in: types } },
        ],
      });
    }
  }

  // 4. Canonical Experience Level Filter (entry, mid, senior, lead, executive)
  if (params.experienceLevel) {
    const rawLevels = params.experienceLevel.split(",").map((l) => l.trim().toLowerCase()).filter(Boolean);
    const validLevels = ["entry", "mid", "senior", "lead", "executive"];
    const levels = rawLevels.filter((l) => validLevels.includes(l));

    if (levels.length > 0) {
      andConditions.push({
        experienceLevel: { in: levels as any[] },
      });
    }
  }

  // 5. Canonical Work Mode / Location Type Filter (remote, hybrid, onsite)
  if (params.locationType) {
    const rawLocTypes = params.locationType.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
    const validLocTypes = ["remote", "hybrid", "onsite"];
    const locTypes = rawLocTypes.filter((t) => validLocTypes.includes(t));

    if (locTypes.length > 0) {
      andConditions.push({
        locationType: { in: locTypes as any[] },
      });
    }
  }

  // 6. Remote Toggle Filter
  if (params.remote) {
    andConditions.push({
      OR: [
        { isRemote: true },
        { locationType: "remote" },
      ],
    });
  }

  // 7. Salary Min Filter
  if (params.salaryMin && params.salaryMin > 0) {
    andConditions.push({
      OR: [
        { salaryMax: { gte: params.salaryMin } },
        { salaryMin: { gte: params.salaryMin } },
        { salaryMin: 0 },
      ],
    });
  }

  // 8. Date Posted Filter Enforcement: STRICT 7-DAY MAXIMUM VISIBILITY WINDOW
  const now = new Date();
  const clockSkewTolerance = new Date(now.getTime() + 5 * 60 * 1000);
  const max7DayCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  let effectiveCutoff = max7DayCutoff;

  const rawDateFilter = params.datePosted || "";
  if (rawDateFilter === "24h") {
    effectiveCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  } else if (rawDateFilter === "3d") {
    effectiveCutoff = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
  } else if (rawDateFilter === "7d") {
    effectiveCutoff = max7DayCutoff;
  } else if (params.postedAfter) {
    const parsed = new Date(params.postedAfter);
    if (!isNaN(parsed.getTime()) && parsed > max7DayCutoff) {
      effectiveCutoff = parsed;
    }
  }

  andConditions.push({
    postedAtDate: {
      gte: effectiveCutoff,
      lte: clockSkewTolerance,
    },
  });

  // 9. Company Filter
  if (params.companyFilter) {
    const comp = params.companyFilter.trim();
    if (comp) {
      andConditions.push({
        company: { contains: comp, mode: "insensitive" as const },
      });
    }
  }

  const baseWhere = getActiveJobWhereClause({ source: "careers" });

  const whereClause: any = {
    AND: [
      baseWhere,
      ...andConditions,
      ...(sortMode === 'relevance' && normalizedUserSkills.length > 0
        ? [
            {
              OR: [
                { skills: { hasSome: normalizedUserSkills } },
                ...BROAD_TECH_ROLE_TITLES.map((role) => ({
                  title: { contains: role, mode: "insensitive" as const },
                })),
              ],
            },
          ]
        : []),
    ],
  };

  // --------------------------------------------------------------------------
  // Sort Mode: 'latest' (Default)
  // Highly optimized database-level pagination and count.
  // --------------------------------------------------------------------------
  if (sortMode === 'latest') {
    const offset = (page - 1) * limit;
    const [totalFound, pageJobs] = await Promise.all([
      prisma.job.count({ where: whereClause }),
      prisma.job.findMany({
        where: whereClause,
        orderBy: [
          { priorityRank: "asc" },
          { postedAtDate: "desc" },
          { id: "desc" },
        ],
        take: limit,
        skip: offset,
      }),
    ]);

    const totalPages = Math.ceil(totalFound / limit) || 1;

    const now2 = Date.now();
    let expandedBuckets2 = 0;
    if (pageJobs.length > 0) {
      const oldest = pageJobs[pageJobs.length - 1];
      const oldestCandidateDate = oldest.postedAtDate ? new Date(oldest.postedAtDate).getTime() : now2;
      const ageMs2 = now2 - oldestCandidateDate;
      expandedBuckets2 = Math.min(7, Math.max(1, Math.ceil(ageMs2 / (24 * 60 * 60 * 1000))));
    }

    return {
      jobs: pageJobs,
      totalFound,
      totalPages,
      page,
      limit,
      expandedBuckets: expandedBuckets2,
      newestJobAt: pageJobs[0]?.postedAtDate ?? null,
      oldestJobAt: pageJobs[pageJobs.length - 1]?.postedAtDate ?? null,
    };
  }

  // --------------------------------------------------------------------------
  // Sort Mode: 'relevance' (Match My Skills)
  // Fetch skill-matching candidates and calculate relevance suitability scores
  // --------------------------------------------------------------------------
  const candidateJobs = await prisma.job.findMany({
    where: whereClause,
    orderBy: [
      { priorityRank: "asc" },
      { postedAtDate: "desc" },
      { id: "desc" },
    ],
  });

  const scoredCandidates = candidateJobs.map((job) => {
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

    return {
      ...job,
      userMatchScore: suitability.baseRelevanceScore,
      suitabilityScore: suitability.suitabilityScore,
      rankingMetadata: suitability.metadata,
    };
  });

  // --------------------------------------------------------------------------
  // Sort Mode: 'relevance' (default for skill matching)
  // Filter for relevant jobs (userMatchScore > 0 when user skills are present)
  // Matching is an eligibility gate. Once eligible, priority and freshness are
  // applied before pagination; a high score cannot bypass the priority system.
  // --------------------------------------------------------------------------
  const relevantCandidates = normalizedUserSkills.length > 0
    ? scoredCandidates.filter((j) => j.userMatchScore > 0)
    : scoredCandidates;

  relevantCandidates.sort((a, b) => {
    const aRank = a.priorityRank ?? getPriorityRankForCompany(a.company);
    const bRank = b.priorityRank ?? getPriorityRankForCompany(b.company);
    if (aRank !== bRank) {
      return aRank - bRank;
    }

    const aDate = a.postedAtDate ? new Date(a.postedAtDate).getTime() : 0;
    const bDate = b.postedAtDate ? new Date(b.postedAtDate).getTime() : 0;
    if (bDate !== aDate) {
      return bDate - aDate;
    }

    if (b.userMatchScore !== a.userMatchScore) {
      return b.userMatchScore - a.userMatchScore;
    }

    return b.id.localeCompare(a.id);
  });

  const totalFound = relevantCandidates.length;
  const totalPages = Math.ceil(totalFound / limit) || 1;
  const offset = (page - 1) * limit;
  const pageJobs = relevantCandidates.slice(offset, offset + limit);

  // Calculate expanded daily buckets
  const nowTime = Date.now();
  let expandedBuckets = 0;
  if (relevantCandidates.length > 0) {
    const oldestCandidateDate = new Date(relevantCandidates[relevantCandidates.length - 1].postedAtDate || nowTime).getTime();
    const ageMs = nowTime - oldestCandidateDate;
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
  keywords: string[]
): Promise<{ success: boolean; count: number; addedJobs?: number; updatedJobs?: number; skippedJobs?: number; newJobs?: any[]; metrics?: any; error?: string }> {
  let crawlRunId: string | null = null;
  const { startCrawlRun, updateCrawlRunSuccess, updateCrawlRunFailure } = await import("./crawl-logger");
  try {
    console.log(`[Pipeline] Starting sync for source: ${source}`);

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

    crawlRunId = await startCrawlRun({
      category: source === "careers" ? "COMPANY_CAREER" as any : "JOB_PORTAL" as any,
      provider: source.toUpperCase(),
      companiesTargeted: source === "careers" ? 509 : 1,
    });

    let successCount = 0;
    let jobsAdded = 0;
    let jobsUpdated = 0;
    let jobsUnchanged = 0;
    const rejectedNoDate = 0;
    let rejectedTooOld = 0;
    let rejectedNoSkill = 0;
    let rawFetchedCount = 0;
    let indiaEligibleCount = 0;
    let normalizedCount = 0;
    let freshWithin168hCount = 0;
    let duplicatesRemovedCount = 0;
    const newJobsList: any[] = [];

    if (source === "careers") {
      let allRawJobs: any[] = [];
      try {
        console.log(`[Pipeline] Executing ONE single shared board acquisition for ${source}...`);
        allRawJobs = await adapter.fetchJobs({
          keywords: keywordsToSearch,
          location: "India",
          page: 1,
        });
      } catch (err: any) {
        console.error(`[Pipeline] Fetch failed for ${source}:`, err.message);
      }

      rawFetchedCount = allRawJobs.length;
      indiaEligibleCount = allRawJobs.length; // ATS APIs strictly filter countryCode === "IN" before returning

      console.log(`[Pipeline] Total raw careers jobs acquired in single pass: ${rawFetchedCount}`);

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

      // Progressive loop over 7 daily windows
      const requestNow = new Date();
      const relevantJobKeys = new Set<string>();

      for (let day = 0; day < 7; day++) {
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

            if (!unified.dedupeHash) {
              throw new Error("Missing dedupeHash from adapter mapping");
            }

            const hasValidPostedAt = Boolean(unified.postedAt && !isNaN(new Date(unified.postedAt).getTime()));
            const jobDate: Date | null = hasValidPostedAt ? new Date(unified.postedAt!) : null;

            if (jobDate && (Date.now() - jobDate.getTime() > TEN_DAYS_MS)) {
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

            const { normalizeJobUrl, isValidJobUrl, validateJobSourceIntegrity } = require("./job-url-integrity");
            const targetRawUrl = unified.applyUrl || unified.sourceUrl;
            const cleanUrl = normalizeJobUrl(source, targetRawUrl);

            if (!cleanUrl || !isValidJobUrl(cleanUrl)) {
              // Step 3 Requirement: Reject job record if valid job-specific URL cannot be determined
              continue;
            }

            const integrity = validateJobSourceIntegrity(source, cleanUrl);
            if (integrity.isHomepage || integrity.isInvalidUrl) {
              continue;
            }

            const finalSource = integrity.correctedSource;
            const classified = classifySourceCategory(finalSource, unified.sourceProvider);

            try {
              const existingJob = await prisma.job.findUnique({
                where: { dedupeHash: unified.dedupeHash },
              });

              if (existingJob) {
                const targetApplyUrl = unified.applyUrl || existingJob.applyUrl;
                const targetSourceUrl = unified.sourceUrl || existingJob.sourceUrl;
                const targetPostedAtDate = jobDate || existingJob.postedAtDate;

                const hasChanges =
                  existingJob.applyUrl !== targetApplyUrl ||
                  existingJob.sourceUrl !== targetSourceUrl ||
                  existingJob.postedAtDate.getTime() !== targetPostedAtDate.getTime();

                await prisma.job.update({
                  where: { id: existingJob.id },
                  data: {
                    fetchedAt: new Date(),
                    applyUrl: targetApplyUrl,
                    sourceUrl: targetSourceUrl,
                    sourceCategory: classified.category,
                    sourceProvider: classified.provider,
                    postedAtDate: targetPostedAtDate, // Retains employer ATS posting date; NEVER crawl time!
                    postedAt: toRelativeTimeString(targetPostedAtDate),
                    matchScore: calculatedScore,
                    priorityRank: getPriorityRankForCompany(unified.company),
                    matchedSkill,
                    isActive: true,
                  },
                });

                if (hasChanges) {
                  jobsUpdated++;
                } else {
                  jobsUnchanged++;
                }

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

                let pgType = "full_time";
                if (unified.jobType === "full-time") pgType = "full_time";
                else if (unified.jobType === "part-time") pgType = "part_time";
                else if (
                  ["contract", "internship", "freelance"].includes(unified.jobType || "")
                ) {
                  pgType = unified.jobType || "full_time";
                }

                const newJob = await prisma.job.create({
                  data: {
                    title: unified.title,
                    company: unified.company,
                    companyLogo: unified.companyLogoUrl || unified.company.charAt(0),
                    companyColor: getCompanyColor(source),
                    location: unified.location || "Remote, India",
                    locationType: (unified.location?.toLowerCase().includes("hybrid") ? "hybrid" : (unified.isRemote ? "remote" : "onsite")) as any,
                    salary: salaryString,
                    salaryMin: unified.salaryMin || 0,
                    salaryMax: unified.salaryMax || 0,
                    experience: experienceString,
                    experienceLevel: (unified.experienceLevel || "mid") as any,
                    type: pgType as any,
                    jobType: unified.jobType,
                    skills: unified.skills,
                    matchScore: calculatedScore,
                    priorityRank: getPriorityRankForCompany(unified.company),
                    postedAt: toRelativeTimeString(jobDate),
                    postedAtDate: jobDate || new Date(),
                    description: unified.description,
                    descriptionHtml: unified.descriptionHtml,
                    source: source,
                    sourceCategory: classified.category,
                    sourceProvider: classified.provider,
                    sourceId: unified.sourceId,
                    sourceUrl: unified.sourceUrl,
                    applyUrl: unified.applyUrl,
                    city: unified.city,
                    country: unified.country,
                    isRemote: unified.isRemote,
                    salaryCurrency: unified.salaryCurrency,
                    salaryPeriod: unified.salaryPeriod,
                    fetchedAt: unified.fetchedAt || new Date(),
                    dedupeHash: unified.dedupeHash,
                    category: "Engineering",
                    featured: false,
                    matchedSkill,
                    isActive: true,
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
                console.log(`[Pipeline Duplicate Race Suppressed] Job with hash ${unified.dedupeHash} was inserted concurrently.`);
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
      for (const keyword of keywordsToSearch) {
        try {
          console.log(`[Pipeline] Fetching jobs from ${source} for keyword: "${keyword}"`);
          const rawJobs = await adapter.fetchJobs({
            keywords: [keyword],
            location: "India",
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
          const matchedSkill: string | null = raw._matchedSkill || null;

          const { normalizeJobUrl, isValidJobUrl, validateJobSourceIntegrity } = require("./job-url-integrity");
          const rawTargetUrl = unified.applyUrl || unified.sourceUrl;
          const cleanUrl = normalizeJobUrl(source, rawTargetUrl);

          if (!cleanUrl || !isValidJobUrl(cleanUrl)) {
            continue;
          }

          const integrity = validateJobSourceIntegrity(source, cleanUrl);
          if (integrity.isHomepage || integrity.isInvalidUrl) {
            continue;
          }

          const finalSource = integrity.correctedSource;
          const classified = classifySourceCategory(finalSource);

          // RULE 1: Parse the posted date; fall back to now if unparseable so the job still enters DB
          let jobDate = unified.postedAt ? new Date(unified.postedAt) : null;
          if (!jobDate || isNaN(jobDate.getTime())) {
            jobDate = new Date();
          }
          const ageMs = Date.now() - jobDate.getTime();
          if (ageMs > TEN_DAYS_MS) {
            rejectedTooOld++;
            continue;
          }

          // RULE 2: Matched skill verification
          if (!matchedSkill) {
            rejectedNoSkill++;
            continue;
          }

          const existingJob = await prisma.job.findUnique({
            where: { dedupeHash: unified.dedupeHash },
          });

          if (existingJob) {
            await prisma.job.update({
              where: { id: existingJob.id },
              data: {
                fetchedAt: new Date(),
                applyUrl: unified.applyUrl || existingJob.applyUrl,
                sourceUrl: unified.sourceUrl || existingJob.sourceUrl,
                postedAtDate: jobDate,
                postedAt: toRelativeTimeString(jobDate),
                priorityRank: getPriorityRankForCompany(unified.company),
                matchedSkill,
                expiresAt: new Date(Date.now() + TEN_DAYS_MS),
                isActive: true,
              },
            });
            jobsUpdated++;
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

            const newJob = await prisma.job.create({
              data: {
                title: unified.title,
                company: unified.company,
                companyLogo: unified.companyLogoUrl || unified.company.charAt(0),
                companyColor: getCompanyColor(source),
                location: unified.location || "Remote, India",
                locationType: (unified.location?.toLowerCase().includes("hybrid") ? "hybrid" : (unified.isRemote ? "remote" : "onsite")) as any,
                salary: salaryString,
                salaryMin: unified.salaryMin || 0,
                salaryMax: unified.salaryMax || 0,
                experience: experienceString,
                experienceLevel: (unified.experienceLevel || "mid") as any,
                type: pgType as any,
                jobType: unified.jobType,
                skills: unified.skills,
                matchScore: 70 + Math.floor(Math.random() * 25),
                priorityRank: getPriorityRankForCompany(unified.company),
                postedAt: toRelativeTimeString(jobDate),
                postedAtDate: jobDate,
                description: unified.description,
                descriptionHtml: unified.descriptionHtml,
                source: source,
                sourceId: unified.sourceId,
                sourceUrl: unified.sourceUrl,
                applyUrl: unified.applyUrl,
                city: unified.city,
                country: unified.country,
                isRemote: unified.isRemote,
                salaryCurrency: unified.salaryCurrency,
                salaryPeriod: unified.salaryPeriod,
                expiresAt: new Date(Date.now() + TEN_DAYS_MS),
                fetchedAt: unified.fetchedAt || new Date(),
                dedupeHash: unified.dedupeHash,
                category: "Engineering",
                featured: Math.random() > 0.85,
                matchedSkill,
                isActive: true,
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
      console.log(
        `[Pipeline] Soft-deactivated ${expired.count} jobs older than 60-day DB retention cutoff for ${source}`
      );
    } catch (pgErr) {
      console.error("Error updating retention jobs in PG:", pgErr);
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

    const metrics = {
      rawFetched: rawFetchedCount,
      IndiaEligible: indiaEligibleCount,
      freshWithin168h: freshWithin168hCount,
      normalized: normalizedCount,
      newInserted: jobsAdded,
      existingUpdated: jobsUpdated,
      existingUnchanged: jobsUnchanged,
      rejected: rejectedNoDate + rejectedTooOld + rejectedNoSkill,
      duplicatesRemoved: duplicatesRemovedCount,
    };

    console.log(`\n[Pipeline Acquisition Metrics Summary for ${source}]`, metrics);

    if (crawlRunId) {
      await updateCrawlRunSuccess(crawlRunId, {
        companiesTargeted: source === "careers" ? 509 : 1,
        companiesProcessed: source === "careers" ? 509 : 1,
        fetched: rawFetchedCount,
        normalized: normalizedCount,
        inserted: jobsAdded,
        updated: jobsUpdated,
        deduplicated: duplicatesRemovedCount,
        rejected: rejectedNoDate + rejectedTooOld + rejectedNoSkill,
        failed: 0,
      });
    }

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

    if (typeof crawlRunId !== "undefined" && crawlRunId) {
      await updateCrawlRunFailure(crawlRunId, error.message);
    }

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
