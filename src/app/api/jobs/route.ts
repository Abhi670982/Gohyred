import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateJobsQuery } from "@/lib/api-validators";
import { calculateRelevanceScore } from "@/lib/relevance";
import { calculateCandidateSuitability } from "@/lib/candidate-suitability";
import { KNOWN_JOB_PORTAL_PROVIDERS } from "@/lib/source-category";
import { queryCareersJobs, JOB_LIST_SELECT, LIGHT_JOB_LIST_SELECT, techRoleFallbackScore } from "@/lib/pipeline";
import { dedupeDbJobs } from "@/lib/job-identity";
import { classifyJobDepartment } from "@/lib/departments";
import { Prisma, Job, JobType, ExperienceLevel, JobSourceCategory } from "@prisma/client";
import {
  buildJobsCacheKey, getCachedJobs, setCachedJobs,
  getJobsVersion, getSourceVersion,
  trySingleFlightLock, releaseSingleFlightLock, waitForSingleFlight,
  incMetric,
  DEFAULT_JOBS_CACHE_TTL_SECONDS, HARD_EXPIRY_SECONDS,
} from "@/lib/jobs-cache";

export const dynamic = "force-dynamic";

// ─── Lightweight response mapper (used for cache entries) ────────────────────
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
    experience: job.experience,
    type:
      job.type === "full_time" ? "full-time"
        : job.type === "part_time" ? "part-time"
          : job.type,
    skills: job.skills,
    matchScore: job.matchScore,
    postedAt: job.postedAt,
    postedAtDate: job.postedAtDate,
    featured: job.featured,
    source: job.source,
    sourceCategory: job.sourceCategory,
    applyUrl: job.applyUrl,
  };
}

// ─── Full mapper (used for single job detail) ───────────────────────────────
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
      job.type === "full_time" ? "full-time"
        : job.type === "part_time" ? "part-time"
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

import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";

// ─── POST - Create a Job (Admin Only) ──────────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }
    const body = await req.json();
    const { title, company, location, salary, description, source, applyUrl } = body;
    if (!title || !company) {
      return NextResponse.json({ success: false, error: "title and company are required" }, { status: 400 });
    }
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
        fetchedAt: new Date(),
        department: classifyJobDepartment(String(title), [], null),
      }
    });
    return NextResponse.json({ success: true, data: mapJob(job) }, { status: 201 });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to create job");
  }
}

// ─── Shared helper: build query conditions from search params ───────────────
function buildQueryConditions(params: {
  q: string; source: string; location: string; jobType: string;
  experienceLevel: string; remote: string; skills: string; postedAfter: string;
  category: string; department: string; datePosted: string;
  isProUser: boolean; allowedSources: string[] | null; requestedSources: string[];
  requestedCategory: JobSourceCategory | null; rawCategoryParam: string;
  isRelevanceMode: boolean;
}): { conditions: Prisma.JobWhereInput; datePosted: string } {
  const {
    q, source, location, jobType, experienceLevel, remote, skills,
    postedAfter, category, department, datePosted: datePostedParam,
    isProUser, allowedSources, requestedSources, requestedCategory,
    rawCategoryParam, isRelevanceMode,
  } = params;

  const andConditions: Prisma.JobWhereInput[] = [];
  const PORTAL_SOURCES = Array.from(KNOWN_JOB_PORTAL_PROVIDERS);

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

  // 2. Source-category separation
  if (requestedCategory) {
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

  // 3. Source filter with subscription gating
  if (!isProUser && allowedSources) {
    if (source) {
      const validSources = requestedSources.filter((s) => allowedSources!.includes(s));
      andConditions.push({ source: { in: validSources.length > 0 ? validSources : allowedSources } });
    } else {
      andConditions.push({ source: { in: allowedSources } });
    }
  } else if (source) {
    andConditions.push({ source: { in: requestedSources } });
  }

  // 4. Location
  if (location) {
    andConditions.push({
      OR: [
        { location: { contains: location, mode: "insensitive" } },
        { city: { contains: location, mode: "insensitive" } },
        { country: { contains: location, mode: "insensitive" } },
      ],
    });
  }

  // 5. Job type
  if (jobType) {
    const types = jobType.split(",").map((t) => t.trim().toLowerCase());
    const mappedTypes = types.map((t) => t === "full-time" ? "full_time" : t === "part-time" ? "part_time" : t);
    andConditions.push({ OR: [{ type: { in: mappedTypes as JobType[] } }, { jobType: { in: types } }] });
  }

  // 6. Experience level
  if (experienceLevel) {
    const levels = experienceLevel.split(",").map((l) => l.trim().toLowerCase());
    andConditions.push({ experienceLevel: { in: levels as ExperienceLevel[] } });
  }

  // 7. Department
  if (department) {
    const departments = department.split(",").map((d) => d.trim().toUpperCase()).filter(Boolean);
    if (departments.length === 1) andConditions.push({ department: departments[0] });
    else if (departments.length > 1) andConditions.push({ department: { in: departments } });
  }

  // 8. Remote
  if (remote === "true") {
    andConditions.push({
      OR: [
        { isRemote: true },
        { locationType: "remote" },
        { location: { contains: "remote", mode: "insensitive" } },
      ],
    });
  }

  // 9. Skills filter (only for non-relevance mode)
  if (skills && !isRelevanceMode) {
    const skillList = skills.split(",").map((s) => s.trim()).filter(Boolean);
    if (skillList.length > 0) {
      const variations: string[] = [];
      for (const skill of skillList) {
        variations.push(skill, skill.toLowerCase(), skill.toUpperCase());
        variations.push(skill.charAt(0).toUpperCase() + skill.slice(1).toLowerCase());
      }
      andConditions.push({
        OR: [
          ...skillList.map((s) => ({ matchedSkill: { equals: s, mode: "insensitive" as const } })),
          { skills: { hasSome: Array.from(new Set(variations)) } },
        ],
      });
    }
  }

  // 10. Date posted filter
  const clockSkewTolerance = new Date(Date.now() + 5 * 60 * 1000);
  let dateLimit: Date | null = null;
  if (datePostedParam) {
    const d = new Date();
    if (datePostedParam === "24h") d.setHours(d.getHours() - 24);
    else if (datePostedParam === "3d") d.setDate(d.getDate() - 3);
    else if (datePostedParam === "7d") d.setDate(d.getDate() - 7);
    else if (datePostedParam === "30d") d.setDate(d.getDate() - 30);
    dateLimit = d;
  } else if (postedAfter) {
    const parsed = new Date(postedAfter);
    if (!isNaN(parsed.getTime())) dateLimit = parsed;
  }
  if (dateLimit) {
    andConditions.push({ postedAtDate: { gte: dateLimit, lte: clockSkewTolerance } });
  }

  // 11. Category
  if (category) {
    andConditions.push({ category: { contains: category, mode: "insensitive" } });
  }

  // 12. Active jobs only
  const { getActiveJobWhereClause } = require("@/lib/job-freshness");
  andConditions.push(getActiveJobWhereClause());

  return {
    conditions: andConditions.length > 0 ? { AND: andConditions } : {},
    datePosted: datePostedParam,
  };
}

// ─── GET - Read Jobs ───────────────────────────────────────────────────────
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    // ── Single job detail (no caching needed) ──────────────────────────
    if (id) {
      const job = await prisma.job.findUnique({ where: { id } });
      const { isJobActive } = await import("@/lib/job-freshness");
      if (!job || !isJobActive(job)) {
        return NextResponse.json({ success: false, error: "Job not found" }, { status: 404 });
      }
      return NextResponse.json({ success: true, data: mapJob(job) });
    }

    // ── Parse & validate ───────────────────────────────────────────────
    const validated = validateJobsQuery(searchParams);
    const q = validated.q || searchParams.get("q") || "";
    const source = searchParams.get("source") || "";
    const location = validated.location || searchParams.get("location") || "";
    const jobType = searchParams.get("jobType") || "";
    const experienceLevel = searchParams.get("experienceLevel") || "";
    const remote = searchParams.get("remote") || "";
    const skills = validated.skills || searchParams.get("skills") || "";
    const postedAfter = searchParams.get("postedAfter") || "";
    const category = searchParams.get("category") || "";
    const department = searchParams.get("department") || "";
    const datePosted = searchParams.get("datePosted") || "";
    const page = validated.page;
    const limit = validated.limit;
    const sortBy = validated.sortBy;

    // ── Auth (runs regardless of cache — needed for entitlements) ───────
    const { getOrCreateMongoUser } = await import("@/lib/auth-sync");
    const authUser = await getOrCreateMongoUser();
    let isProUser = false;
    let allowedSources: string[] | null = null;

    const { getPermittedJobSources } = await import("@/lib/subscription");
    const permissionsPromise = authUser
      ? getPermittedJobSources(authUser.id)
      : Promise.resolve({ isPro: false, allowedSources: ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "careers", "company_career"] as string[] | null });
    const profilePromise = authUser
      ? prisma.profile.findUnique({
          where: { userId: authUser.id },
          select: { skills: { select: { name: true } } },
        })
      : Promise.resolve(null);

    // ── Match My Skills gate ───────────────────────────────────────────
    const isMatchSkillsRequest = searchParams.get("matchSkills") === "1";
    if (isMatchSkillsRequest) {
      if (process.env.MATCH_MY_SKILLS_ENABLED === 'false') {
        return NextResponse.json({ success: false, disabled: true, error: 'Match My Skills is temporarily unavailable.' }, { status: 503 });
      }
      const { checkMatchSkillsEntitlement } = await import("@/lib/entitlements");
      const gate = authUser
        ? await checkMatchSkillsEntitlement(authUser.id, authUser.clerkId ?? undefined)
        : { allowed: false, code: "UPGRADE_TO_PRO", message: "Sign in and upgrade to Pro to use Match My Skills." };
      if (!gate.allowed) {
        return NextResponse.json({ success: false, error: gate.message, code: gate.code }, { status: 403 });
      }
    }

    // ── Search entitlement ─────────────────────────────────────────────
    if (authUser) {
      const isManualSearch = searchParams.get("manualSearch") === "1";
      if (isManualSearch && !isMatchSkillsRequest) {
        const topSearchHashParams = new URLSearchParams();
        if (q) topSearchHashParams.set("q", q);
        if (location) topSearchHashParams.set("location", location);
        const isDefaultSearch = topSearchHashParams.size === 0;
        const searchHash = require("crypto").createHash("sha256").update(topSearchHashParams.toString()).digest("hex");
        const { checkSearchEntitlement } = await import("@/lib/entitlements");
        const searchEntitlement = await checkSearchEntitlement(authUser.id, searchHash, isDefaultSearch);
        if (!searchEntitlement.allowed) {
          return NextResponse.json({ success: false, error: searchEntitlement.message || searchEntitlement.code, code: searchEntitlement.code }, { status: 403 });
        }
      }
    }

    // ── Await parallel auth queries ────────────────────────────────────
    const [permissionsResult, userProfile] = await Promise.all([permissionsPromise, profilePromise]);
    if (authUser) {
      isProUser = permissionsResult.isPro;
      allowedSources = permissionsResult.allowedSources;
    } else {
      allowedSources = ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "careers", "company_career"];
    }

    const rawCategoryParam = (searchParams.get("sourceCategory") || searchParams.get("category") || "").toUpperCase().trim();
    const requestedSources = source ? source.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : [];

    const isCareersOnly = requestedSources.length > 0 && requestedSources.some((s) => ["careers", "company_career", "company_website"].includes(s));
    const isPortalOnly = requestedSources.length > 0 && !isCareersOnly && requestedSources.every((s) => Array.from(KNOWN_JOB_PORTAL_PROVIDERS).includes(s));
    const requestedCategory: JobSourceCategory | null =
      rawCategoryParam === "COMPANY_CAREER" || rawCategoryParam === "CAREERS" ? JobSourceCategory.COMPANY_CAREER
        : rawCategoryParam === "JOB_PORTAL" || rawCategoryParam === "PORTAL" ? JobSourceCategory.JOB_PORTAL
          : isCareersOnly ? JobSourceCategory.COMPANY_CAREER
            : isPortalOnly ? JobSourceCategory.JOB_PORTAL : null;

    // ── Relevance mode disabled ────────────────────────────────────────
    if ((sortBy as string) === "relevance" && !source && rawCategoryParam !== "COMPANY_CAREER") {
      return NextResponse.json({ success: false, disabled: true, error: "Relevance sorting is temporarily unavailable." }, { status: 503 });
    }

    // ── Resolve user skills (for personalized scoring if needed later) ─
    let userResumeSkills: string[] = [];
    if (userProfile && userProfile.skills.length > 0) {
      userResumeSkills = userProfile.skills.map((s) => s.name);
    }
    if (userResumeSkills.length === 0 && skills) {
      userResumeSkills = skills.split(",").map((s) => s.trim()).filter(Boolean);
    }

    // ════════════════════════════════════════════════════════════════════
    // CAREERS FAST-PATH (no q/location/jobType/experienceLevel filters)
    // ════════════════════════════════════════════════════════════════════
    if ((source === "careers" || rawCategoryParam === "COMPANY_CAREER") && !q && !location && !jobType && !experienceLevel) {
      const sortMode: 'latest' | 'oldest' | 'relevance' =
        (sortBy as string) === 'oldest' || searchParams.get('order') === 'asc' ? 'oldest'
          : (sortBy as string) === 'relevance' ? 'relevance' : 'latest';

      // Try Redis cache for careers fast-path
      const [globalVersion, careersVersion] = await Promise.all([getJobsVersion(), getSourceVersion("careers")]);
      const isSortOldest = sortMode === 'oldest';
      const cacheKey = buildJobsCacheKey({
        version: globalVersion, sourceVersion: careersVersion,
        source: "careers", category: "COMPANY_CAREER",
        query: "", location: "", skills: "", remote: "",
        jobType: "", experience: "", datePosted: "", department: "",
        sortBy: sortMode, order: isSortOldest ? "asc" : "desc",
        page, limit,
      });

      const cached = await getCachedJobs(cacheKey);
      if (cached) {
        const ageSec = (Date.now() - cached.createdAt) / 1000;
        if (ageSec < DEFAULT_JOBS_CACHE_TTL_SECONDS) {
          // FRESH HIT — return immediately, zero DB
          incMetric("hit");
          const resp = NextResponse.json({ success: true, data: cached.data, total: cached.total, page: cached.page, totalPages: cached.totalPages, meta: { careersFreshnessWindowHours: 720 } });
          resp.headers.set("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
          return resp;
        }
        if (ageSec < HARD_EXPIRY_SECONDS) {
          // STALE HIT — return immediately + background refresh
          incMetric("staleHit");
          fireBackgroundRefresh(cacheKey, async () => {
            const res = await queryCareersJobs({ userSkills: [], page, limit, sortMode });
            return { data: res.jobs.map(mapJobListJob), total: res.totalFound, page, totalPages: res.totalPages };
          });
          const resp = NextResponse.json({ success: true, data: cached.data, total: cached.total, page: cached.page, totalPages: cached.totalPages, meta: { careersFreshnessWindowHours: 720 } });
          resp.headers.set("Cache-Control", "public, max-age=0, stale-while-revalidate=600");
          return resp;
        }
      }

      // MISS — single-flight protected
      incMetric("miss");
      const lockResult = await trySingleFlightLock(cacheKey);
      if (!lockResult.acquired) {
        // Another instance is refreshing — wait for it
        const waited = await waitForSingleFlight(cacheKey, lockResult.lockKey);
        if (waited) {
          incMetric("hit");
          const resp = NextResponse.json({ success: true, data: waited.data, total: waited.total, page: waited.page, totalPages: waited.totalPages, meta: { careersFreshnessWindowHours: 720 } });
          resp.headers.set("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
          return resp;
        }
        // Wait failed — fall through to DB
      }

      try {
        const careersRes = await queryCareersJobs({ userSkills: userResumeSkills, page, limit, sortMode });
        const jobs = careersRes.jobs.map(mapJobListJob);
        await setCachedJobs(cacheKey, { data: jobs, total: careersRes.totalFound, page, totalPages: careersRes.totalPages, createdAt: Date.now() });
        const resp = NextResponse.json({ success: true, data: jobs, total: careersRes.totalFound, page, totalPages: careersRes.totalPages, meta: { careersFreshnessWindowHours: 720, oldestJobAt: careersRes.oldestJobAt, newestJobAt: careersRes.newestJobAt, skillsUsed: userResumeSkills.map((s) => s.toLowerCase().trim()).filter(Boolean) } });
        resp.headers.set("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
        return resp;
      } finally {
        await releaseSingleFlightLock(lockResult.lockKey);
      }
    }

    // ════════════════════════════════════════════════════════════════════
    // GENERAL PATH — DB-level pagination + Redis cache
    // ════════════════════════════════════════════════════════════════════
    const isRelevanceMode = (sortBy as string) === "relevance";
    const isSortOldest = (sortBy as string) === 'oldest' || searchParams.get('order') === 'asc';

    if (!isRelevanceMode) {
      const [globalVersion, sourceCat] = await Promise.all([
        getJobsVersion(),
        getSourceVersion(requestedCategory === JobSourceCategory.COMPANY_CAREER ? "careers" : requestedCategory === JobSourceCategory.JOB_PORTAL ? "portals" : "all"),
      ]);

      const cacheKey = buildJobsCacheKey({
        version: globalVersion, sourceVersion: sourceCat,
        source: source || "all", category: rawCategoryParam || "all",
        query: q, location, skills, remote, jobType,
        experience: experienceLevel, datePosted, department,
        sortBy: sortBy as string, order: isSortOldest ? "asc" : "desc",
        page, limit,
      });

      // ── Cache check ──────────────────────────────────────────────────
      const cached = await getCachedJobs(cacheKey);
      if (cached) {
        const ageSec = (Date.now() - cached.createdAt) / 1000;
        if (ageSec < DEFAULT_JOBS_CACHE_TTL_SECONDS) {
          // FRESH HIT — return immediately
          incMetric("hit");
          const resp = NextResponse.json({ success: true, data: cached.data, total: cached.total, page: cached.page, totalPages: cached.totalPages });
          resp.headers.set("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
          return resp;
        }
        if (ageSec < HARD_EXPIRY_SECONDS) {
          // STALE HIT — return immediately + background refresh
          incMetric("staleHit");
          const queryConditions = buildQueryConditions({
            q, source, location, jobType, experienceLevel, remote, skills,
            postedAfter, category, department, datePosted,
            isProUser, allowedSources, requestedSources, requestedCategory,
            rawCategoryParam, isRelevanceMode,
          });
          fireBackgroundRefresh(cacheKey, async () => {
            const [total, dbJobs] = await Promise.all([
              prisma.job.count({ where: queryConditions.conditions }),
              prisma.job.findMany({
                where: queryConditions.conditions, select: LIGHT_JOB_LIST_SELECT,
                orderBy: isSortOldest ? [{ postedAtDate: "asc" }, { id: "asc" }] : [{ postedAtDate: "desc" }, { id: "desc" }],
                skip: (page - 1) * limit, take: limit,
              }),
            ]);
            return { data: dbJobs.map(mapJobListJob), total, page, totalPages: Math.ceil(total / limit) || 1 };
          });
          const resp = NextResponse.json({ success: true, data: cached.data, total: cached.total, page: cached.page, totalPages: cached.totalPages });
          resp.headers.set("Cache-Control", "public, max-age=0, stale-while-revalidate=600");
          return resp;
        }
      }

      // ── Cache miss — single-flight protected ─────────────────────────
      incMetric("miss");
      const lockResult = await trySingleFlightLock(cacheKey);
      if (!lockResult.acquired) {
        const waited = await waitForSingleFlight(cacheKey, lockResult.lockKey);
        if (waited) {
          incMetric("hit");
          const resp = NextResponse.json({ success: true, data: waited.data, total: waited.total, page: waited.page, totalPages: waited.totalPages });
          resp.headers.set("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
          return resp;
        }
      }

      try {
        const queryConditions = buildQueryConditions({
          q, source, location, jobType, experienceLevel, remote, skills,
          postedAfter, category, department, datePosted,
          isProUser, allowedSources, requestedSources, requestedCategory,
          rawCategoryParam, isRelevanceMode,
        });

        const [total, dbJobs] = await Promise.all([
          prisma.job.count({ where: queryConditions.conditions }),
          prisma.job.findMany({
            where: queryConditions.conditions, select: LIGHT_JOB_LIST_SELECT,
            orderBy: isSortOldest ? [{ postedAtDate: "asc" }, { id: "asc" }] : [{ postedAtDate: "desc" }, { id: "desc" }],
            skip: (page - 1) * limit, take: limit,
          }),
        ]);
        const totalPages = Math.ceil(total / limit) || 1;
        const jobs = dbJobs.map(mapJobListJob);

        await setCachedJobs(cacheKey, { data: jobs, total, page, totalPages, createdAt: Date.now() });
        const resp = NextResponse.json({ success: true, data: jobs, total, page, totalPages });
        resp.headers.set("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
        return resp;
      } finally {
        await releaseSingleFlightLock(lockResult.lockKey);
      }
    }

    // ── Relevance mode (disabled, preserved for future) ────────────────
    const { MAX_SAFE_QUERY_LIMIT } = await import("@/lib/pipeline");
    const queryConditions = buildQueryConditions({
      q, source, location, jobType, experienceLevel, remote, skills,
      postedAfter, category, department, datePosted,
      isProUser, allowedSources, requestedSources, requestedCategory,
      rawCategoryParam, isRelevanceMode,
    });
    const allCandidateJobs = await prisma.job.findMany({
      where: queryConditions.conditions, select: JOB_LIST_SELECT,
      orderBy: [{ postedAtDate: "desc" }, { id: "desc" }], take: MAX_SAFE_QUERY_LIMIT,
    });
    const { unique: deduped } = dedupeDbJobs(allCandidateJobs);
    const scoredJobs = deduped.map((job) => {
      const suitability = calculateCandidateSuitability(
        { title: job.title, company: job.company, skills: job.skills, description: job.description, requirements: job.requirements, postedAtDate: job.postedAtDate },
        { userSkills: userResumeSkills }
      );
      const baseScore = suitability.baseRelevanceScore;
      return { ...job, matchScore: baseScore > 0 ? baseScore : techRoleFallbackScore(job.title, userResumeSkills.length > 0), suitabilityScore: suitability.suitabilityScore };
    });
    scoredJobs.sort((a: any, b: any) => {
      if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
      if (b.suitabilityScore !== a.suitabilityScore) return b.suitabilityScore - a.suitabilityScore;
      const aDate = a.postedAtDate ? new Date(a.postedAtDate).getTime() : 0;
      const bDate = b.postedAtDate ? new Date(b.postedAtDate).getTime() : 0;
      if (bDate !== aDate) return bDate - aDate;
      return b.id.localeCompare(a.id);
    });
    const total = scoredJobs.length;
    const totalPages = Math.ceil(total / limit);
    return NextResponse.json({ success: true, data: scoredJobs.slice((page - 1) * limit, page * limit).map(mapJobListJob), total, page, totalPages });

  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Something went wrong";
    return NextResponse.json({ success: false, error: errorMessage }, { status: 500 });
  }
}

// ─── Background refresh helper (fire-and-forget, single-flight protected) ──
function fireBackgroundRefresh(
  cacheKey: string,
  fetchFn: () => Promise<{ data: any[]; total: number; page: number; totalPages: number }>
): void {
  (async () => {
    incMetric("refreshStarted");
    const { acquired, lockKey } = await trySingleFlightLock(cacheKey);
    if (!acquired) return;
    try {
      const result = await fetchFn();
      await setCachedJobs(cacheKey, { data: result.data, total: result.total, page: result.page, totalPages: result.totalPages, createdAt: Date.now() });
      incMetric("refreshCompleted");
    } catch {
      incMetric("refreshFailed");
    } finally {
      await releaseSingleFlightLock(lockKey);
    }
  })();
}

// ─── PUT / DELETE (Admin Only, unchanged) ───────────────────────────────────
export async function PUT(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    const body = await req.json();
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id") || body.id;
    if (!id || typeof id !== "string") return NextResponse.json({ success: false, error: "Job id is required" }, { status: 400 });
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
    const updatedJob = await prisma.job.update({ where: { id }, data: dataToUpdate });
    return NextResponse.json({ success: true, data: { _id: updatedJob.id, title: updatedJob.title, company: updatedJob.company, location: updatedJob.location, salary: updatedJob.salary, description: updatedJob.description, source: updatedJob.source, applyUrl: updatedJob.applyUrl, postedAt: updatedJob.postedAt, postedAtDate: updatedJob.postedAtDate, createdAt: updatedJob.createdAt, updatedAt: updatedJob.updatedAt } });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to update job");
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id || typeof id !== "string") return NextResponse.json({ success: false, error: "Job id is required" }, { status: 400 });
    const deletedJob = await prisma.job.delete({ where: { id } });
    return NextResponse.json({ success: true, data: { _id: deletedJob.id, title: deletedJob.title, company: deletedJob.company, location: deletedJob.location, salary: deletedJob.salary, description: deletedJob.description, source: deletedJob.source, applyUrl: deletedJob.applyUrl, postedAt: deletedJob.postedAt, postedAtDate: deletedJob.postedAtDate, createdAt: deletedJob.createdAt, updatedAt: deletedJob.updatedAt }, message: "Job deleted successfully" });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to delete job");
  }
}
