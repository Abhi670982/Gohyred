import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateJobsQuery } from "@/lib/api-validators";
import { calculateRelevanceScore } from "@/lib/relevance";
import { calculateCandidateSuitability } from "@/lib/candidate-suitability";
import { KNOWN_JOB_PORTAL_PROVIDERS } from "@/lib/source-category";
import { queryCareersJobs, JOB_LIST_SELECT, techRoleFallbackScore } from "@/lib/pipeline";
import { dedupeDbJobs } from "@/lib/job-identity";
import { Prisma, Job, JobType, ExperienceLevel, JobSourceCategory } from "@prisma/client";

export const dynamic = "force-dynamic";

// Accepts both full Job rows and the lighter JOB_LIST_SELECT projection used
// when ranking thousands of jobs (sourceProvider / descriptionHtml are excluded).
function mapJob(job: Partial<Job> | null) {
  if (!job) return null;
  return {
    _id: job.id,
    title: job.title,
    company: job.company,
    companyLogo: job.companyLogo,
    companyColor: job.companyColor,
    location: job.location,
    locationType: job.locationType,
    salary: job.salary,
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    experience: job.experience,
    experienceLevel: job.experienceLevel,
    type:
      job.type === "full_time"
        ? "full-time"
        : job.type === "part_time"
          ? "part-time"
          : job.type,
    skills: job.skills,
    matchScore: job.matchScore,
    matchedSkill: job.matchedSkill,
    postedAt: job.postedAt,
    postedAtDate: job.postedAtDate,
    description: job.description,
    requirements: job.requirements,
    responsibilities: job.responsibilities,
    benefits: job.benefits,
    applicants: job.applicants,
    featured: job.featured,
    category: job.category,
    source: job.source,
    applyUrl: job.applyUrl,
    sourceId: job.sourceId,
    sourceUrl: job.sourceUrl,
    city: job.city,
    country: job.country,
    isRemote: job.isRemote,
    jobType: job.jobType,
    salaryCurrency: job.salaryCurrency,
    salaryPeriod: job.salaryPeriod,
    descriptionHtml: job.descriptionHtml,
    expiresAt: job.expiresAt,
    fetchedAt: job.fetchedAt,
    dedupeHash: job.dedupeHash,
    isActive: job.isActive,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

function mapJobListJob(job: Partial<Job> | null) {
  if (!job) return null;
  return {
    _id: job.id,
    title: job.title,
    company: job.company,
    companyLogo: job.companyLogo,
    companyColor: job.companyColor,
    location: job.location,
    locationType: job.locationType,
    salary: job.salary,
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    experience: job.experience,
    experienceLevel: job.experienceLevel,
    type:
      job.type === "full_time"
        ? "full-time"
        : job.type === "part_time"
          ? "part-time"
          : job.type,
    skills: job.skills,
    matchScore: job.matchScore,
    matchedSkill: job.matchedSkill,
    postedAt: job.postedAt,
    postedAtDate: job.postedAtDate,
    applicants: job.applicants,
    featured: job.featured,
    category: job.category,
    source: job.source,
    applyUrl: job.applyUrl,
    sourceId: job.sourceId,
    sourceUrl: job.sourceUrl,
    city: job.city,
    country: job.country,
    isRemote: job.isRemote,
    jobType: job.jobType,
    salaryCurrency: job.salaryCurrency,
    salaryPeriod: job.salaryPeriod,
    expiresAt: job.expiresAt,
    fetchedAt: job.fetchedAt,
    dedupeHash: job.dedupeHash,
    isActive: job.isActive,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";

// 1. POST - Create a Job (Admin Only)
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const body = await req.json();
    const { title, company, location, salary, description, source, applyUrl } = body;

    // Validate required fields
    if (!title || !company) {
      return NextResponse.json(
        { success: false, error: "title and company are required fields" },
        { status: 400 }
      );
    }

    // Create in PostgreSQL
    const job = await prisma.job.create({
      data: {
        title: String(title).slice(0, 200),
        company: String(company).slice(0, 200),
        location: location ? String(location).slice(0, 200) : null,
        salary: salary ? String(salary).slice(0, 100) : null,
        description: description ? String(description).slice(0, 10000) : null,
        source: source ? String(source).slice(0, 50) : null,
        applyUrl: applyUrl ? String(applyUrl).slice(0, 1000) : null,
        postedAt: "Just now",
        postedAtDate: new Date(),
        fetchedAt: new Date()
      }
    });

    // Map output to MongoDB-like payload
    const mappedJob = {
      _id: job.id,
      title: job.title,
      company: job.company,
      location: job.location,
      salary: job.salary,
      description: job.description,
      source: job.source,
      applyUrl: job.applyUrl,
      postedAt: job.postedAt,
      postedAtDate: job.postedAtDate,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt
    };

    return NextResponse.json(
      { success: true, data: mappedJob },
      { status: 201 }
    );
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to create job");
  }
}

// 2. GET - Read Jobs (Single, Specific, or Filtered Search)
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    // Get specific job
    if (id) {
      const job = await prisma.job.findUnique({
        where: { id },
      });
      // A job that is expired/inactive must never be served, even by direct id.
      const { isJobActive } = await import("@/lib/job-freshness");
      if (!job || !isJobActive(job)) {
        return NextResponse.json(
          { success: false, error: "Job not found" },
          { status: 404 }
        );
      }

      return NextResponse.json({ success: true, data: mapJob(job) });
    }

    // Get filtered jobs

    const validated = validateJobsQuery(searchParams);
    const q = validated.q || searchParams.get("q") || "";
    const source = searchParams.get("source") || "";
    const location = validated.location || searchParams.get("location") || "";
    const jobType = searchParams.get("jobType") || "";
    const experienceLevel = searchParams.get("experienceLevel") || "";
    const remote = searchParams.get("remote") || "";
    const salaryMin = searchParams.get("salaryMin") || "";
    const salaryMax = searchParams.get("salaryMax") || "";
    const skills = validated.skills || searchParams.get("skills") || "";
    const postedAfter = searchParams.get("postedAfter") || "";
    const category = searchParams.get("category") || "";

    const page = validated.page;
    const limit = validated.limit;
    const sortBy = validated.sortBy;

    // Retrieve user for entitlement check and personalization
    const { getOrCreateMongoUser } = await import("@/lib/auth-sync");
    const authUser = await getOrCreateMongoUser();
    let isProUser = false;
    let allowedSources: string[] | null = null;

    // ── Match My Skills entitlement gate ────────────────────────────────────
    // Only user-initiated matches (matchSkills=1) consume a daily use. The
    // marker is sent exclusively by the "Match My Skills" button; pagination,
    // cache-restores, and URL restores re-fetch the same query WITHOUT it, so
    // they never consume extra uses. The gate runs BEFORE any querying so a
    // denied user never triggers the expensive ranking work.
    const isMatchSkillsRequest = searchParams.get("matchSkills") === "1";
    if (isMatchSkillsRequest) {
      const { checkMatchSkillsEntitlement } = await import("@/lib/entitlements");
      const gate = authUser
        ? await checkMatchSkillsEntitlement(authUser.id, authUser.clerkId ?? undefined)
        : {
            allowed: false,
            code: "UPGRADE_TO_PRO",
            message: "Sign in and upgrade to Pro to use Match My Skills.",
          };
      if (!gate.allowed) {
        return NextResponse.json(
          { success: false, error: gate.message, code: gate.code },
          { status: 403 }
        );
      }
    }

    if (authUser) {
      // Intent hash excludes pagination/sorting
      const intentHashParams = new URLSearchParams();
      if (q) intentHashParams.set("q", q);
      if (source) intentHashParams.set("source", source);
      if (location) intentHashParams.set("location", location);
      if (jobType) intentHashParams.set("jobType", jobType);
      if (experienceLevel) intentHashParams.set("experienceLevel", experienceLevel);
      if (remote) intentHashParams.set("remote", remote);
      if (salaryMin) intentHashParams.set("salaryMin", salaryMin);
      if (salaryMax) intentHashParams.set("salaryMax", salaryMax);
      if (skills) intentHashParams.set("skills", skills);
      if (postedAfter) intentHashParams.set("postedAfter", postedAfter);
      if (category) intentHashParams.set("category", category);
      
      const isDefaultSearch = intentHashParams.size === 0 || (intentHashParams.size === 1 && intentHashParams.has("source"));
      
      const searchHash = require("crypto").createHash("sha256").update(intentHashParams.toString()).digest("hex");

      // Match My Skills is gated by its own dedicated daily entitlement above;
      // it must NOT also consume (or be blocked by) the free distinct-search
      // limit, so the search-entitlement check is skipped for match requests.
      if (!isMatchSkillsRequest) {
        const { checkSearchEntitlement } = await import("@/lib/entitlements");
        const searchEntitlement = await checkSearchEntitlement(authUser.id, searchHash, isDefaultSearch);
        if (!searchEntitlement.allowed) {
          return NextResponse.json(
            {
              success: false,
              error: searchEntitlement.message || searchEntitlement.code,
              code: searchEntitlement.code,
            },
            { status: 403 }
          );
        }
      }

      const { getPermittedJobSources } = await import("@/lib/subscription");
      const check = await getPermittedJobSources(authUser.id);
      isProUser = check.isPro;
      allowedSources = check.allowedSources;
    } else {
      allowedSources = ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "careers", "company_career"];
    }

    const andConditions: Prisma.JobWhereInput[] = [];

    // 1. Full-text search
    if (q) {
      andConditions.push({
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { company: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
        ],
      });
    }

    // ── STRICT SOURCE-CATEGORY SEPARATION ────────────────────────────────────
    // Company Career jobs and Live Portal jobs are mutually exclusive. The
    // category is taken from the sourceCategory param, or derived from the
    // requested sources when the param is absent. A job belongs to a section
    // ONLY if its category matches OR (legacy rows with NULL category) its
    // source is unambiguous for that section. Portal jobs can never appear in
    // the careers section and careers jobs can never appear in the portals
    // section.
    const PORTAL_SOURCES = Array.from(KNOWN_JOB_PORTAL_PROVIDERS);
    const rawCategoryParam = (searchParams.get("sourceCategory") || searchParams.get("category") || "").toUpperCase().trim();

    const requestedSources = source
      ? source.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
      : [];

    // Derive the category when the caller did not request one explicitly.
    // The two sections are mutually exclusive, so if the requested sources
    // mention careers AT ALL (legacy URLs / stale cached queries may mix them
    // with portals), the request is treated as a careers request — a portal
    // source can never pull careers jobs into the portals section, or vice-versa.
    const isCareersOnly =
      requestedSources.length > 0 &&
      requestedSources.some((s) => ["careers", "company_career", "company_website"].includes(s));
    const isPortalOnly =
      requestedSources.length > 0 &&
      !isCareersOnly &&
      requestedSources.every((s) => PORTAL_SOURCES.includes(s));
    const requestedCategory: JobSourceCategory | null =
      rawCategoryParam === "COMPANY_CAREER" || rawCategoryParam === "CAREERS"
        ? JobSourceCategory.COMPANY_CAREER
        : rawCategoryParam === "JOB_PORTAL" || rawCategoryParam === "PORTAL"
          ? JobSourceCategory.JOB_PORTAL
          : isCareersOnly
            ? JobSourceCategory.COMPANY_CAREER
            : isPortalOnly
              ? JobSourceCategory.JOB_PORTAL
              : null;

    if (requestedCategory) {
      // Category allowlist — includes legacy rows whose sourceCategory is NULL
      // but whose source unambiguously belongs to this section.
      if (requestedCategory === JobSourceCategory.COMPANY_CAREER) {
        andConditions.push({
          OR: [
            { sourceCategory: JobSourceCategory.COMPANY_CAREER },
            { AND: [{ source: "careers" }, { sourceCategory: null }] },
          ],
        });
      } else {
        andConditions.push({
          OR: [
            { sourceCategory: JobSourceCategory.JOB_PORTAL },
            { AND: [{ source: { in: PORTAL_SOURCES } }, { sourceCategory: null }] },
          ],
        });
      }
    }

    // 2. Multi-source filter with Backend Subscription Gating.
    // NOTE: no category OR fallback here — a source-filtered request must match
    // BOTH the source AND (if requested) the category, so a portal source query
    // can never pull in careers jobs or vice-versa.
    if (!isProUser && allowedSources) {
      if (source) {
        const validSources = requestedSources.filter((s) => allowedSources!.includes(s));
        andConditions.push({
          source: { in: validSources.length > 0 ? validSources : allowedSources },
        });
      } else {
        andConditions.push({
          source: { in: allowedSources },
        });
      }
    } else if (source) {
      andConditions.push({
        source: { in: requestedSources },
      });
    }

    // 3. Location filter
    if (location) {
      andConditions.push({
        OR: [
          { location: { contains: location, mode: "insensitive" } },
          { city: { contains: location, mode: "insensitive" } },
          { country: { contains: location, mode: "insensitive" } },
        ],
      });
    }

    // 4. Job type filter
    if (jobType) {
      const types = jobType.split(",").map((t) => t.trim().toLowerCase());
      const mappedTypes = types.map((t) => {
        if (t === "full-time") return "full_time";
        if (t === "part-time") return "part_time";
        return t;
      });
      andConditions.push({
        OR: [{ type: { in: mappedTypes as JobType[] } }, { jobType: { in: types } }],
      });
    }

    // 5. Experience level filter
    if (experienceLevel) {
      const levels = experienceLevel
        .split(",")
        .map((l) => l.trim().toLowerCase());
      andConditions.push({
        experienceLevel: { in: levels as ExperienceLevel[] },
      });
    }

    // 6. Remote toggle
    if (remote === "true") {
      andConditions.push({
        OR: [
          { isRemote: true },
          { locationType: "remote" },
          { location: { contains: "remote", mode: "insensitive" } },
        ],
      });
    }

    // 7. Salary range filter
    if (salaryMin || salaryMax) {
      if (salaryMin) {
        andConditions.push({
          OR: [
            { salaryMax: { gte: parseInt(salaryMin, 10) } },
            { salaryMin: { gte: parseInt(salaryMin, 10) } },
            { salaryMin: 0 },
          ],
        });
      }
      if (salaryMax) {
        andConditions.push({
          OR: [
            { salaryMin: { lte: parseInt(salaryMax, 10) } },
            { salaryMax: { lte: parseInt(salaryMax, 10) } },
            { salaryMin: 0 },
          ],
        });
      }
    }

    // 8. Skills filter
    // In relevance mode skills come from the user's profile and drive RANKING,
    // not eligibility — hard-filtering would silently drop most portal jobs
    // (which often lack a skills array) before scoring even happens.
    if (skills && (sortBy as string) !== "relevance") {
      const skillList = skills
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (skillList.length > 0) {
        const skillVariations = [];
        for (const skill of skillList) {
          skillVariations.push(skill);
          skillVariations.push(skill.toLowerCase());
          skillVariations.push(skill.toUpperCase());
          const capitalized = skill.charAt(0).toUpperCase() + skill.slice(1).toLowerCase();
          skillVariations.push(capitalized);
        }
        const uniqueVariations = Array.from(new Set(skillVariations));

        andConditions.push({
          OR: [
            ...skillList.map((skill) => ({
              matchedSkill: { equals: skill, mode: "insensitive" as const },
            })),
            { skills: { hasSome: uniqueVariations } },
          ],
        });
      }
    }

    // 9. Dynamic Date Posted Filter (User selection or standard active cutoff)
    const clockSkewTolerance = new Date(Date.now() + 5 * 60 * 1000);
    const datePosted = searchParams.get("datePosted") || "";
    let dateLimit: Date | null = null;
    if (datePosted) {
      const d = new Date();
      if (datePosted === "24h") d.setHours(d.getHours() - 24);
      else if (datePosted === "3d") d.setDate(d.getDate() - 3);
      else if (datePosted === "7d") d.setDate(d.getDate() - 7);
      else if (datePosted === "30d") d.setDate(d.getDate() - 30);
      dateLimit = d;
    } else if (postedAfter) {
      const parsed = new Date(postedAfter);
      if (!isNaN(parsed.getTime())) {
        dateLimit = parsed;
      }
    }

    if (dateLimit) {
      andConditions.push({
        postedAtDate: {
          gte: dateLimit,
          lte: clockSkewTolerance,
        },
      });
    }

    // 10. Category filter
    if (category) {
      andConditions.push({
        category: { contains: category, mode: "insensitive" },
      });
    }

    // 11. Filter out expired, closed, or stale jobs (>30 days old)
    const { getActiveJobWhereClause } = await import("@/lib/job-freshness");
    andConditions.push(getActiveJobWhereClause());

    const queryConditions: Prisma.JobWhereInput =
      andConditions.length > 0 ? { AND: andConditions } : {};

    // 13. Server-side Resume Relevance Skill Resolution
    // Re-use authUser that was already fetched above — no duplicate DB call.
    let userResumeSkills: string[] = [];
    if (authUser) {
      const userProfile = await prisma.profile.findUnique({
        where: { userId: authUser.id },
        select: { skills: { select: { name: true } } },
      });
      if (userProfile && userProfile.skills.length > 0) {
        userResumeSkills = userProfile.skills.map((s) => s.name);
      }
    }

    if (userResumeSkills.length === 0 && skills) {
      userResumeSkills = skills.split(",").map((s) => s.trim()).filter(Boolean);
    }

    // Dedicated fast-path for Company Careers using shared queryCareersJobs service
    if ((source === "careers" || rawCategoryParam === "COMPANY_CAREER") && !q && !location && !jobType && !experienceLevel) {
      // Map sortBy param → sortMode for queryCareersJobs.
      // 'postedAt' (default/latest) → 'latest': pure chronological DESC, null dates last.
      // 'relevance'                  → 'relevance': tier DESC → score DESC → date DESC.
      const sortMode: 'latest' | 'oldest' | 'relevance' =
        (sortBy as string) === 'oldest' || searchParams.get('order') === 'asc' ? 'oldest' : (sortBy as string) === 'relevance' ? 'relevance' : 'latest';

      const careersRes = await queryCareersJobs({
        userSkills: userResumeSkills,
        page,
        limit,
        sortMode,
      });

      const total = careersRes.totalFound;
      const totalPages = careersRes.totalPages;
      const pageJobs = careersRes.jobs;
      const jobs = pageJobs.map(mapJobListJob);

      const getSourceCount = async (src: string) => {
        const baseConditions = andConditions.filter((c) => !c.source);
        baseConditions.push({ source: src });
        return prisma.job.count({
          where: baseConditions.length > 0 ? { AND: baseConditions } : {},
        });
      };

      const [wellfoundCount, careersCount, aggregatorCount] = await Promise.all([
        getSourceCount("wellfound"),
        getSourceCount("careers"),
        getSourceCount("aggregator"),
      ]);

      return NextResponse.json({
        success: true,
        data: jobs,
        total,
        page,
        totalPages,
        sourceCounts: {
          wellfound: wellfoundCount,
          careers: careersCount,
          aggregator: aggregatorCount,
        },
        meta: {
          careersFreshnessWindowHours: 720,
          oldestJobAt: careersRes.oldestJobAt,
          newestJobAt: careersRes.newestJobAt,
          skillsUsed: userResumeSkills.map((s) => s.toLowerCase().trim()).filter(Boolean),
        },
      });
    }

    const isRelevanceMode = (sortBy as string) === "relevance";

    // Fast-path: database-level pagination if not matching by relevance and no user skills are present
    if (!isRelevanceMode && userResumeSkills.length === 0) {
      const total = await prisma.job.count({
        where: queryConditions,
      });

      const totalPages = Math.ceil(total / limit) || 1;

      const dbJobs = await prisma.job.findMany({
        where: queryConditions,
        select: JOB_LIST_SELECT,
        orderBy: (sortBy as string) === 'oldest' || searchParams.get('order') === 'asc'
          ? [{ postedAtDate: "asc" }, { id: "asc" }]
          : [{ postedAtDate: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
      });

      const { unique: dedupedJobs } = dedupeDbJobs(dbJobs);
      const jobs = dedupedJobs.map(mapJobListJob);

      const getSourceCount = async (src: string) => {
        const baseConditions = andConditions.filter((c) => !c.source);
        baseConditions.push({ source: src });
        return prisma.job.count({
          where: baseConditions.length > 0 ? { AND: baseConditions } : {},
        });
      };

      const [wellfoundCount, careersCount, aggregatorCount] = await Promise.all([
        getSourceCount("wellfound"),
        getSourceCount("careers"),
        getSourceCount("aggregator"),
      ]);

      return NextResponse.json({
        success: true,
        data: jobs,
        total,
        page,
        totalPages,
        sourceCounts: {
          wellfound: wellfoundCount,
          careers: careersCount,
          aggregator: aggregatorCount,
        },
      });
    }

    // Retrieve all active matching candidates for server-side relevance ranking.
    // Only the columns the UI needs are fetched (excludes the large
    // descriptionHtml blob) so ranking thousands of jobs stays fast.
    const allCandidateJobs = await prisma.job.findMany({
      where: queryConditions,
      select: JOB_LIST_SELECT,
      // postedAtDate DESC with NULL (dateless) jobs last — real posting dates
      // always rank above dateless rows, never crawl time.
      orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
    });

    // Server-side global dedup (authoritative): one card per canonical
    // fingerprint, so a user can never see the same job twice from any source.
    const { unique: allCandidateJobsUnique } = dedupeDbJobs(allCandidateJobs);

    // Score all candidates against the user's resume/profile.
    // Relevance mode uses the SAME suitability engine as the Company Careers
    // fast-path (skills + experience + freshness), so both sections rank by the
    // same criteria; matchScore exposed to the UI is the skill-match percentage.
    const scoredJobs = allCandidateJobsUnique.map((job) => {
      if (userResumeSkills.length === 0) {
        return { ...job, matchScore: 0 };
      }

      if (isRelevanceMode) {
        const suitability = calculateCandidateSuitability(
          {
            title: job.title,
            company: job.company,
            skills: job.skills,
            description: job.description,
            requirements: job.requirements,
            postedAtDate: job.postedAtDate,
          },
          { userSkills: userResumeSkills }
        );
        const baseScore = suitability.baseRelevanceScore;
        // Company-career crawls rarely tag skills, so a job whose title names a
        // broad tech role is treated as a related opportunity when it scored 0%
        // (mirrors the careers fast-path) — engineering roles surface instead of
        // being buried among unrelated 0% jobs.
        const score =
          baseScore > 0
            ? baseScore
            : techRoleFallbackScore(job.title, userResumeSkills.length > 0);
        return {
          ...job,
          matchScore: score,
          suitabilityScore: suitability.suitabilityScore,
        };
      }

      const score = calculateRelevanceScore(
        {
          title: job.title,
          skills: job.skills,
          description: job.description,
          requirements: job.requirements,
        },
        userResumeSkills
      );
      return { ...job, matchScore: score };
    });

    let finalDataset = scoredJobs;

    if (isRelevanceMode && userResumeSkills.length > 0) {
      // Rank EVERY job in the section — no eligibility filter, so even low/0%
      // matches are included (mirrors queryCareersJobs). Pagination below slices
      // this complete ranked set, and `total` reflects the whole dataset.
      finalDataset = scoredJobs;

      // Best skill matches first (0% matches sink to the bottom, still included):
      // skill match % DESC → suitability DESC → postedAtDate DESC → id DESC.
      finalDataset.sort((a: any, b: any) => {
        if (b.matchScore !== a.matchScore) {
          return b.matchScore - a.matchScore;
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
    } else if (userResumeSkills.length > 0) {
      // Non-relevance browsing with profile skills: keep EVERY valid job in the
      // section (never silently drop 0%-match jobs — that made the website show
      // far fewer jobs than the DB contains). Quality-tier ordering is
      // preserved: best matches first, then newest, 0% matches sink to bottom
      // but remain visible.
      finalDataset = scoredJobs;

      finalDataset.sort((a, b) => {
        const aTier = a.matchScore >= 70 ? 3 : a.matchScore >= 35 ? 2 : 1;
        const bTier = b.matchScore >= 70 ? 3 : b.matchScore >= 35 ? 2 : 1;

        if (bTier !== aTier) {
          return bTier - aTier; // Quality Tier precedence
        }

        const aDate = a.postedAtDate ? new Date(a.postedAtDate).getTime() : 0;
        const bDate = b.postedAtDate ? new Date(b.postedAtDate).getTime() : 0;
        if (bDate !== aDate) {
          return bDate - aDate;
        }
        if (b.matchScore !== a.matchScore) {
          return b.matchScore - a.matchScore;
        }
        return b.id.localeCompare(a.id);
      });
    }

    const total = finalDataset.length;
    const totalPages = Math.ceil(total / limit);
    const offset = (page - 1) * limit;
    const pageJobs = finalDataset.slice(offset, offset + limit);

    const jobs = pageJobs.map(mapJobListJob);

    // Dynamic counts per source
    const getSourceCount = async (src: string) => {
      const baseConditions = andConditions.filter((c) => !c.source);
      baseConditions.push({ source: src });
      return prisma.job.count({
        where: baseConditions.length > 0 ? { AND: baseConditions } : {},
      });
    };

    const [wellfoundCount, careersCount, aggregatorCount] = await Promise.all([
      getSourceCount("wellfound"),
      getSourceCount("careers"),
      getSourceCount("aggregator"),
    ]);

    const sourceCounts = {
      wellfound: wellfoundCount,
      careers: careersCount,
      aggregator: aggregatorCount,
    };

    return NextResponse.json({
      success: true,
      data: jobs,
      total,
      page,
      totalPages,
      sourceCounts,
      meta: {
        careersFreshnessWindowHours: 240, // Hard 10-day window
        oldestJobAt: jobs[jobs.length - 1]?.postedAtDate ?? null,
        newestJobAt: jobs[0]?.postedAtDate ?? null,
        skillsUsed: skills ? skills.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : [],
      },
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Something went wrong";
    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    );
  }
}

// 3. PUT - Update a Job (Admin Only)
export async function PUT(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const body = await req.json();
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id") || body.id;

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { success: false, error: "Job id is required to update a job" },
        { status: 400 }
      );
    }

    const { title, company, location, salary, description, source, applyUrl, type } = body;
    const dataToUpdate: Prisma.JobUpdateInput = {};

    if (title !== undefined) dataToUpdate.title = String(title).slice(0, 200);
    if (company !== undefined) dataToUpdate.company = String(company).slice(0, 200);
    if (location !== undefined) dataToUpdate.location = location ? String(location).slice(0, 200) : null;
    if (salary !== undefined) dataToUpdate.salary = salary ? String(salary).slice(0, 100) : null;
    if (description !== undefined) dataToUpdate.description = description ? String(description).slice(0, 10000) : null;
    if (source !== undefined) dataToUpdate.source = source ? String(source).slice(0, 50) : null;
    if (applyUrl !== undefined) dataToUpdate.applyUrl = applyUrl ? String(applyUrl).slice(0, 1000) : null;

    if (type === "full-time") dataToUpdate.type = "full_time";
    else if (type === "part-time") dataToUpdate.type = "part_time";
    else if (type) dataToUpdate.type = type;

    // Update in Postgres
    const updatedJob = await prisma.job.update({
      where: { id },
      data: dataToUpdate
    });

    // Map output to MongoDB-like payload
    const mappedJob = {
      _id: updatedJob.id,
      title: updatedJob.title,
      company: updatedJob.company,
      location: updatedJob.location,
      salary: updatedJob.salary,
      description: updatedJob.description,
      source: updatedJob.source,
      applyUrl: updatedJob.applyUrl,
      postedAt: updatedJob.postedAt,
      postedAtDate: updatedJob.postedAtDate,
      createdAt: updatedJob.createdAt,
      updatedAt: updatedJob.updatedAt
    };

    return NextResponse.json({ success: true, data: mappedJob });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to update job");
  }
}

// 4. DELETE - Delete a Job (Admin Only)
export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { success: false, error: "Job id is required to delete a job" },
        { status: 400 }
      );
    }

    // Delete in PostgreSQL
    const deletedJob = await prisma.job.delete({
      where: { id }
    });

    const mappedJob = {
      _id: deletedJob.id,
      title: deletedJob.title,
      company: deletedJob.company,
      location: deletedJob.location,
      salary: deletedJob.salary,
      description: deletedJob.description,
      source: deletedJob.source,
      applyUrl: deletedJob.applyUrl,
      postedAt: deletedJob.postedAt,
      postedAtDate: deletedJob.postedAtDate,
      createdAt: deletedJob.createdAt,
      updatedAt: deletedJob.updatedAt
    };

    return NextResponse.json({
      success: true,
      data: mappedJob,
      message: "Job deleted successfully",
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to delete job");
  }
}
