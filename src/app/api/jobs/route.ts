import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateJobsQuery } from "@/lib/api-validators";
import { calculateRelevanceScore } from "@/lib/relevance";
import { calculateCandidateSuitability } from "@/lib/candidate-suitability";
import { KNOWN_JOB_PORTAL_PROVIDERS } from "@/lib/source-category";
import { JOB_LIST_SELECT, LIGHT_JOB_LIST_SELECT, techRoleFallbackScore } from "@/lib/pipeline";
import { dedupeDbJobs } from "@/lib/job-identity";
import { classifyJobDepartment } from "@/lib/departments";
import { getActiveJobWhereClause } from "@/lib/job-freshness";
import { Prisma, Job, JobType, ExperienceLevel, JobSourceCategory } from "@prisma/client";
import { JobsDiagnosticsTracker } from "@/lib/jobs-diagnostics";
import {
  buildJobsCacheKey, getCachedJobs, setCachedJobs,
  buildJobsCountCacheKey, getCachedCount, setCachedCount,
  getJobsVersion, getSourceVersion,
  trySingleFlightLock, releaseSingleFlightLock, waitForSingleFlight,
  incMetric,
  DEFAULT_JOBS_CACHE_TTL_SECONDS, HARD_EXPIRY_SECONDS,
} from "@/lib/jobs-cache";
import {
  parseQueryIntent,
  ParsedQueryIntent,
  calculateQueryRelevance,
  calculateFinalRelevance,
  SEARCH_INTENT_STOP_WORDS,
} from "@/lib/taxonomy";
import { expandLocationTerms } from "@/lib/location-aliases";
import { ES_ENABLED } from "@/lib/search/es-client";
import { tryEsFastPath } from "@/lib/search/search-service";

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
  parsedIntent?: ParsedQueryIntent;
}): { conditions: Prisma.JobWhereInput; datePosted: string } {
  const {
    q, source, location, jobType, experienceLevel, remote, skills,
    postedAfter, category, department, datePosted: datePostedParam,
    isProUser, allowedSources, requestedSources, requestedCategory,
    rawCategoryParam, isRelevanceMode, parsedIntent,
  } = params;

  const andConditions: Prisma.JobWhereInput[] = [];
  const PORTAL_SOURCES = Array.from(KNOWN_JOB_PORTAL_PROVIDERS);

  // 1. Full-text search augmented with deterministic query intent
  if (q) {
    const qTrimmed = q.trim();
    const qVariants = new Set<string>([qTrimmed]);
    const qLower = qTrimmed.toLowerCase();
    if (qLower.includes("full stack")) {
      qVariants.add(qTrimmed.replace(/full\s+stack/gi, "Fullstack"));
    } else if (qLower.includes("fullstack")) {
      qVariants.add(qTrimmed.replace(/fullstack/gi, "Full Stack"));
    }
    if (qLower.includes("front end")) {
      qVariants.add(qTrimmed.replace(/front\s+end/gi, "Frontend"));
    } else if (qLower.includes("frontend")) {
      qVariants.add(qTrimmed.replace(/frontend/gi, "Front End"));
    }
    if (qLower.includes("back end")) {
      qVariants.add(qTrimmed.replace(/back\s+end/gi, "Backend"));
    } else if (qLower.includes("backend")) {
      qVariants.add(qTrimmed.replace(/backend/gi, "Back End"));
    }

    const textOrConditions: Prisma.JobWhereInput[] = [];
    for (const v of qVariants) {
      textOrConditions.push(
        { title: { contains: v, mode: "insensitive" } },
        { company: { contains: v, mode: "insensitive" } },
        { description: { contains: v, mode: "insensitive" } }
      );
    }

    const occupations =
      parsedIntent?.occupations && parsedIntent.occupations.length > 0
        ? parsedIntent.occupations
        : parsedIntent?.occupation
        ? [parsedIntent.occupation]
        : [];

    for (const occ of occupations) {
      textOrConditions.push({
        title: { contains: occ.canonicalTitle, mode: "insensitive" },
      });
      if (occ.canonicalTitle.toLowerCase().includes("full stack")) {
        textOrConditions.push({
          title: { contains: occ.canonicalTitle.replace(/full\s+stack/gi, "Fullstack"), mode: "insensitive" },
        });
      }
      if (occ.name !== occ.canonicalTitle) {
        textOrConditions.push({
          title: { contains: occ.name, mode: "insensitive" },
        });
        if (occ.name.toLowerCase().includes("full stack")) {
          textOrConditions.push({
            title: { contains: occ.name.replace(/full\s+stack/gi, "Fullstack"), mode: "insensitive" },
          });
        }
      }
    }

    if (occupations.length === 0 && parsedIntent?.profession?.departmentCode) {
      textOrConditions.push({
        department: parsedIntent.profession.departmentCode,
      });
    }

    if (parsedIntent?.skills && parsedIntent.skills.length > 0) {
      const skillVariations: string[] = [];
      for (const s of parsedIntent.skills) {
        skillVariations.push(s, s.toLowerCase(), s.toUpperCase());
        skillVariations.push(s.charAt(0).toUpperCase() + s.slice(1).toLowerCase());
      }
      textOrConditions.push({
        skills: { hasSome: Array.from(new Set(skillVariations)) },
      });
    }

    // Strict multi-token AND intersection for non-stopword tokens (e.g. "terraform devops")
    const searchTokens = q
      .toLowerCase()
      .replace(/[|/•·–—,;:()[\]\\-]/g, " ")
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 1 && !SEARCH_INTENT_STOP_WORDS.has(t));

    if (searchTokens.length > 1) {
      const tokenAndConditions: Prisma.JobWhereInput[] = searchTokens.map((token) => {
        const tokenVariations = [token, token.toUpperCase(), token.charAt(0).toUpperCase() + token.slice(1)];
        return {
          OR: [
            { title: { contains: token, mode: "insensitive" } },
            { description: { contains: token, mode: "insensitive" } },
            { skills: { hasSome: tokenVariations } },
          ],
        };
      });

      textOrConditions.push({ AND: tokenAndConditions });
    } else if (searchTokens.length === 1 && searchTokens[0] !== q.trim().toLowerCase()) {
      const token = searchTokens[0];
      const tokenVariations = [token, token.toUpperCase(), token.charAt(0).toUpperCase() + token.slice(1)];
      textOrConditions.push(
        { title: { contains: token, mode: "insensitive" } },
        { description: { contains: token, mode: "insensitive" } },
        { skills: { hasSome: tokenVariations } }
      );
    }

    andConditions.push({ OR: textOrConditions });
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
    const locTerms = expandLocationTerms(location);
    const locOrConditions: Prisma.JobWhereInput[] = [];
    for (const term of locTerms) {
      locOrConditions.push(
        { location: { contains: term, mode: "insensitive" } },
        { city: { contains: term, mode: "insensitive" } },
        { country: { contains: term, mode: "insensitive" } }
      );
    }
    andConditions.push({ OR: locOrConditions });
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
  andConditions.push(getActiveJobWhereClause());

  return {
    conditions: andConditions.length > 0 ? { AND: andConditions } : {},
    datePosted: datePostedParam,
  };
}

// ─── GET - Read Jobs ───────────────────────────────────────────────────────
export async function GET(req: NextRequest) {
  const tracker = new JobsDiagnosticsTracker("/api/jobs", req);
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    // ── Single job detail (no caching needed) ──────────────────────────
    if (id) {
      const job = await tracker.time("jobs_findUnique", () => prisma.job.findUnique({ where: { id } }), true);
      const { isJobActive } = await import("@/lib/job-freshness");
      if (!job || !isJobActive(job)) {
        return tracker.applyHeaders(NextResponse.json({ success: false, error: "Job not found" }, { status: 404 }));
      }
      const data = tracker.timeSync("response_processing", () => mapJob(job));
      return tracker.applyHeaders(NextResponse.json({ success: true, data }));
    }

    // ── Parse & validate ───────────────────────────────────────────────
    const validated = validateJobsQuery(searchParams);
    const q = validated.q || searchParams.get("q") || "";
    const parsedIntent = q ? parseQueryIntent(q) : undefined;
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

    const rawCategoryParam = (searchParams.get("sourceCategory") || searchParams.get("category") || "").toUpperCase().trim();
    const requestedSources = source ? source.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : [];
    const requestedCategory: JobSourceCategory | null =
      rawCategoryParam === "COMPANY_CAREER" || rawCategoryParam === "CAREERS" ? JobSourceCategory.COMPANY_CAREER
        : rawCategoryParam === "JOB_PORTAL" || rawCategoryParam === "PORTAL" ? JobSourceCategory.JOB_PORTAL
          : requestedSources.length > 0 && requestedSources.some((s) => ["careers", "company_career", "company_website"].includes(s)) ? JobSourceCategory.COMPANY_CAREER
            : requestedSources.length > 0 && requestedSources.every((s) => Array.from(KNOWN_JOB_PORTAL_PROVIDERS).includes(s)) ? JobSourceCategory.JOB_PORTAL : null;
    const isRelevanceMode = (sortBy as string) === "relevance";
    const isMatchSkillsRequest = searchParams.get("matchSkills") === "1";

    // ════════════════════════════════════════════════════════════════════
    // CACHE-FIRST FAST PATH — public listing cache BEFORE any auth work.
    // Auth (Clerk + MongoDB user lookup) is expensive. For cacheable public
    // job listings, we check Redis first and return immediately on HIT,
    // skipping all auth, permission, and profile DB queries.
    // ════════════════════════════════════════════════════════════════════
    if (!isRelevanceMode && !isMatchSkillsRequest) {
      // Quick userId peek from Clerk (no DB) — needed only for cache key tier separation
      let cacheTierSuffix = "anon";
      try {
        const { auth } = await import("@clerk/nextjs/server");
        const authData = await tracker.time("clerk_auth_peek", () => auth());
        if (authData?.userId) cacheTierSuffix = "pro"; // optimistic — we cache pro tier on any auth
      } catch { /* no Clerk → anon tier */ }

      const [globalVersion, sourceCat] = await tracker.time("cache_versions_lookup", () => Promise.all([
        getJobsVersion(),
        getSourceVersion(requestedCategory === JobSourceCategory.COMPANY_CAREER ? "careers" : requestedCategory === JobSourceCategory.JOB_PORTAL ? "portals" : "all"),
      ]));
      tracker.incCacheOp(2);

      const isSortOldest = (sortBy as string) === 'oldest' || searchParams.get('order') === 'asc';

      // ── ELASTICSEARCH FAST PATH (flag-gated) ─────────────────────────────
      // Resolves real permissions → tier-isolated Redis key → ONE ES search.
      // Returns null (legacy path continues unchanged) when ES is disabled
      // (default), unconfigured, or failing — never a DB-wide scan.
      if (ES_ENABLED) {
        const esResult = await tryEsFastPath({
          q, source, location, jobType, experienceLevel, remote, skills,
          postedAfter, category, department, datePosted,
          rawCategoryParam, requestedSources, requestedCategory,
          cacheTier: cacheTierSuffix as "anon" | "pro",
          sortBy: sortBy as string, order: isSortOldest ? "asc" : "desc",
          page, limit,
          tracker: {
            time: (name, fn, throwOnError) => tracker.time(name, fn, throwOnError),
            incCacheOp: (n) => tracker.incCacheOp(n),
          },
        });
        if (esResult) {
          const resp = NextResponse.json({ success: true, ...esResult });
          resp.headers.set("Cache-Control", "private, no-store");
          resp.headers.set("X-Search-Engine", "elasticsearch");
          return tracker.applyHeaders(resp);
        }
        // ES unavailable → bounded legacy path below handles the request.
      }

      const cacheKey = buildJobsCacheKey({
        version: globalVersion, sourceVersion: sourceCat,
        source: source || "all", category: rawCategoryParam || "all",
        query: q, location, skills, remote, jobType,
        experience: experienceLevel, datePosted, department,
        sortBy: sortBy as string, order: isSortOldest ? "asc" : "desc",
        page, limit,
      });

      const cached = await tracker.time("cache_lookup", () => getCachedJobs(cacheKey));
      tracker.incCacheOp(1);
      if (cached) {
        const ageSec = (Date.now() - cached.createdAt) / 1000;
        // Negative cache guard: empty results expire after 60s instead of 6 hours
        const isFresh = (cached.data && cached.data.length > 0)
          ? ageSec < DEFAULT_JOBS_CACHE_TTL_SECONDS
          : ageSec < 60;
        if (isFresh) {
          incMetric("hit");
          if (tracker.enabled) console.log(`[jobs-cache] key=${cacheKey.slice(0, 60)}.. hit=fresh tier=${cacheTierSuffix} src=${source || 'all'} page=${page}`);
          const effectiveCachedTotal = Math.max(cached.total, (cached.data || []).length);
          const resp = NextResponse.json({ success: true, data: cached.data, total: effectiveCachedTotal, page: cached.page, totalPages: Math.ceil(effectiveCachedTotal / limit) || cached.totalPages });
          resp.headers.set("Cache-Control", "private, no-store");
          resp.headers.set("X-Jobs-Version", globalVersion);
          resp.headers.set("X-Jobs-Source-Version", sourceCat);
          return tracker.applyHeaders(resp);
        }
        if (ageSec < HARD_EXPIRY_SECONDS && cached.data && cached.data.length > 0) {
          incMetric("staleHit");
          if (tracker.enabled) console.log(`[jobs-cache] key=${cacheKey.slice(0, 60)}.. hit=stale tier=${cacheTierSuffix} age=${Math.round(ageSec)}s`);
          fireBackgroundRefresh(cacheKey, async () => {
            // Background refresh uses DEFAULT (anon) source permissions — no Clerk/MongoDB auth.
            // This is safe because: (1) cache key is user-agnostic, (2) the next real
            // request will produce correctly-permissioned results, (3) anon sources
            // are a superset that covers all users' needs for background data freshness.
            const bgAllowed = ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "careers", "company_career"] as string[];
            const bgConditions = buildQueryConditions({
              q, source, location, jobType, experienceLevel, remote, skills,
              postedAfter, category, department, datePosted,
              isProUser: false, allowedSources: bgAllowed, requestedSources, requestedCategory,
              rawCategoryParam, isRelevanceMode: false,
              parsedIntent,
            });

            const bgCountCacheKey = buildJobsCountCacheKey({
              version: globalVersion, sourceVersion: sourceCat,
              source: source || "all", category: rawCategoryParam || "all",
              query: q, location, skills, remote: remote || "",
              jobType, experience: experienceLevel, datePosted, department,
              postedAfter,
            });
            const bgCachedCount = await getCachedCount(bgCountCacheKey);

            const [total, dbJobs] = await Promise.all([
              bgCachedCount !== null
                ? Promise.resolve(bgCachedCount)
                : prisma.job.count({ where: bgConditions.conditions }),
              prisma.job.findMany({
                where: bgConditions.conditions, select: LIGHT_JOB_LIST_SELECT,
                orderBy: isSortOldest
                  ? [{ postedAtDate: { sort: "asc", nulls: "last" } }, { id: "asc" }]
                  : [{ postedAtDate: { sort: "desc", nulls: "last" } }, { id: "desc" }],
                skip: (page - 1) * limit, take: limit,
              }),
            ]);

            const effectiveTotal = Math.max(total, dbJobs.length);
            if (bgCachedCount === null || (bgCachedCount === 0 && dbJobs.length > 0)) {
              await setCachedCount(bgCountCacheKey, effectiveTotal);
            }

            return { data: dbJobs.map(mapJobListJob), total: effectiveTotal, page, totalPages: Math.ceil(effectiveTotal / limit) || 1 };
          });
          const effectiveCachedTotal = Math.max(cached.total, (cached.data || []).length);
          const resp = NextResponse.json({ success: true, data: cached.data, total: effectiveCachedTotal, page: cached.page, totalPages: Math.ceil(effectiveCachedTotal / limit) || cached.totalPages });
          resp.headers.set("Cache-Control", "private, no-store");
          resp.headers.set("X-Jobs-Version", globalVersion);
          resp.headers.set("X-Jobs-Source-Version", sourceCat);
          return tracker.applyHeaders(resp);
        }
      }

      // CACHE MISS — single-flight protected DB query
      incMetric("miss");
      if (tracker.enabled) console.log(`[jobs-cache] key=${cacheKey.slice(0, 60)}.. miss tier=${cacheTierSuffix} src=${source || 'all'} page=${page}`);
      const lockResult = await tracker.time("lock_acquire", () => trySingleFlightLock(cacheKey));
      tracker.incCacheOp(1);
      if (!lockResult.acquired) {
        const waited = await tracker.time("single_flight_wait", () => waitForSingleFlight(cacheKey, lockResult.lockKey));
        if (waited) {
          incMetric("hit");
          const resp = NextResponse.json({ success: true, data: waited.data, total: waited.total, page: waited.page, totalPages: waited.totalPages });
          resp.headers.set("Cache-Control", "private, no-store");
          resp.headers.set("X-Jobs-Version", globalVersion);
          resp.headers.set("X-Jobs-Source-Version", sourceCat);
          return tracker.applyHeaders(resp);
        }
      }

      // Now we need auth for DB query (subscription gating)
      try {
        const { getOrCreateMongoUser } = await import("@/lib/auth-sync");
        const authUser = await tracker.time("auth_user_lookup", () => getOrCreateMongoUser(), true);
        const { getPermittedJobSources } = await import("@/lib/subscription");
        const permsResult = authUser
          ? await tracker.time("subscription_lookup", () => getPermittedJobSources(authUser.id), true)
          : { isPro: false, allowedSources: ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "careers", "company_career"] as string[] | null };
        const isProUser = authUser ? permsResult.isPro : false;
        const allowedSources = authUser ? permsResult.allowedSources : ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "careers", "company_career"];

        const queryConditions = buildQueryConditions({
          q, source, location, jobType, experienceLevel, remote, skills,
          postedAfter, category, department, datePosted,
          isProUser, allowedSources, requestedSources, requestedCategory,
          rawCategoryParam, isRelevanceMode: false,
          parsedIntent,
        });

        // Check count cache — avoids repeated COUNT(*) when navigating between pages
        // or switching sort order with the same filters. Count is filter-dependent, not page/sort-dependent.
        const countCacheKey = buildJobsCountCacheKey({
          version: globalVersion, sourceVersion: sourceCat,
          source: source || "all", category: rawCategoryParam || "all",
          query: q, location, skills, remote: remote || "",
          jobType, experience: experienceLevel, datePosted, department,
          postedAfter,
        });
        const cachedCount = await tracker.time("count_cache_lookup", () => getCachedCount(countCacheKey));
        tracker.incCacheOp(1);

        let countPromise: Promise<number>;
        if (cachedCount !== null) {
          tracker.timeSync("count_cache_hit", () => cachedCount);
          countPromise = Promise.resolve(cachedCount);
        } else {
          tracker.timeSync("count_cache_miss", () => null);
          countPromise = tracker.time("count_query", () => prisma.job.count({ where: queryConditions.conditions }), true);
        }

        const findManyPromise = tracker.time("jobs_findMany", () => prisma.job.findMany({
          where: queryConditions.conditions, select: LIGHT_JOB_LIST_SELECT,
          orderBy: isSortOldest
            ? [{ postedAtDate: { sort: "asc", nulls: "last" } }, { id: "asc" }]
            : [{ postedAtDate: { sort: "desc", nulls: "last" } }, { id: "desc" }],
          skip: (page - 1) * limit, take: limit,
        }), true);

        const [total, dbJobs] = await tracker.time("parallel_jobs_data_wall", () => Promise.all([countPromise, findManyPromise]));

        const effectiveTotal = Math.max(total, dbJobs.length);
        // Store count in cache for future page navigations or sort changes with same filters
        if (cachedCount === null || (cachedCount === 0 && dbJobs.length > 0)) {
          await tracker.time("count_cache_write", () => setCachedCount(countCacheKey, effectiveTotal));
          tracker.incCacheOp(1);
        }
        const totalPages = Math.ceil(effectiveTotal / limit) || 1;
        const jobs = tracker.timeSync("response_processing", () => dbJobs.map(mapJobListJob));
        await tracker.time("cache_write", () => setCachedJobs(cacheKey, { data: jobs, total: effectiveTotal, page, totalPages, createdAt: Date.now() }));
        tracker.incCacheOp(1);

        const resp = NextResponse.json({ success: true, data: jobs, total: effectiveTotal, page, totalPages });
        resp.headers.set("Cache-Control", "private, no-store");
        resp.headers.set("X-Jobs-Version", globalVersion);
        resp.headers.set("X-Jobs-Source-Version", sourceCat);
        return tracker.applyHeaders(resp);
      } finally {
        await releaseSingleFlightLock(lockResult.lockKey);
      }
    }

    // ════════════════════════════════════════════════════════════════════
    // AUTH REQUIRED PATH — relevance mode, match-skills, or entitlement
    // These paths require user identity for personalization.
    // ════════════════════════════════════════════════════════════════════
    const { getOrCreateMongoUser } = await import("@/lib/auth-sync");
    const authUser = await tracker.time("auth_user_lookup", () => getOrCreateMongoUser(), true);
    let isProUser = false;
    let allowedSources: string[] | null = null;

    const { getPermittedJobSources } = await import("@/lib/subscription");
    const permissionsPromise = authUser
      ? tracker.time("subscription_lookup", () => getPermittedJobSources(authUser.id), true)
      : Promise.resolve({ isPro: false, allowedSources: ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "careers", "company_career"] as string[] | null });
    const profilePromise = authUser
      ? tracker.time("profile_skills_lookup", () => prisma.profile.findUnique({
          where: { userId: authUser.id },
          select: { skills: { select: { name: true } } },
        }), true)
      : Promise.resolve(null);

    // ── Match My Skills gate ───────────────────────────────────────────
    if (isMatchSkillsRequest) {
      if (process.env.MATCH_MY_SKILLS_ENABLED === 'false') {
        return tracker.applyHeaders(NextResponse.json({ success: false, disabled: true, error: 'Match My Skills is temporarily unavailable.' }, { status: 503 }));
      }
      const { checkMatchSkillsEntitlement } = await import("@/lib/entitlements");
      const gate = authUser
        ? await tracker.time("usage_entitlement", () => checkMatchSkillsEntitlement(authUser.id, authUser.clerkId ?? undefined), true)
        : { allowed: false, code: "UPGRADE_TO_PRO", message: "Sign in and upgrade to Pro to use Match My Skills." };
      if (!gate.allowed) {
        return tracker.applyHeaders(NextResponse.json({ success: false, error: gate.message, code: gate.code }, { status: 403 }));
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
        const searchEntitlement = await tracker.time("search_entitlement", () => checkSearchEntitlement(authUser.id, searchHash, isDefaultSearch), true);
        if (!searchEntitlement.allowed) {
          return tracker.applyHeaders(NextResponse.json({ success: false, error: searchEntitlement.message || searchEntitlement.code, code: searchEntitlement.code }, { status: 403 }));
        }
      }
    }

    // ── Await parallel auth queries ────────────────────────────────────
    const [permissionsResult, userProfile] = await tracker.time("parallel_perms_profile_wall", () => Promise.all([permissionsPromise, profilePromise]));
    if (authUser) {
      isProUser = permissionsResult.isPro;
      allowedSources = permissionsResult.allowedSources;
    } else {
      allowedSources = ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "careers", "company_career"];
    }

    // ── Relevance mode disabled ────────────────────────────────────────
    if (isRelevanceMode && !source && rawCategoryParam !== "COMPANY_CAREER") {
      return tracker.applyHeaders(NextResponse.json({ success: false, disabled: true, error: "Relevance sorting is temporarily unavailable." }, { status: 503 }));
    }

    // ── Resolve user skills (for personalized scoring if needed later) ─
    let userResumeSkills: string[] = [];
    if (userProfile && userProfile.skills.length > 0) {
      userResumeSkills = userProfile.skills.map((s) => s.name);
    }
    if (userResumeSkills.length === 0 && skills) {
      userResumeSkills = skills.split(",").map((s) => s.trim()).filter(Boolean);
    }

    // ── Relevance mode (disabled, preserved for future) ────────────────
    const { MAX_SAFE_QUERY_LIMIT } = await import("@/lib/pipeline");
    const queryConditions = buildQueryConditions({
      q, source, location, jobType, experienceLevel, remote, skills,
      postedAfter, category, department, datePosted,
      isProUser, allowedSources, requestedSources, requestedCategory,
      rawCategoryParam, isRelevanceMode,
      parsedIntent,
    });
    const allCandidateJobs = await tracker.time("relevance_candidate_query", () => prisma.job.findMany({
      where: queryConditions.conditions, select: JOB_LIST_SELECT,
      orderBy: [{ postedAtDate: { sort: "desc", nulls: "last" } }, { id: "desc" }], take: MAX_SAFE_QUERY_LIMIT,
    }), true);

    const deduped = tracker.timeSync("relevance_dedupe", () => {
      const { unique } = dedupeDbJobs(allCandidateJobs);
      return unique;
    });

    const scoredJobs = tracker.timeSync("relevance_scoring", () => {
      return deduped.map((job) => {
        const suitability = calculateCandidateSuitability(
          { title: job.title, company: job.company, skills: job.skills, description: job.description, requirements: job.requirements, postedAtDate: job.postedAtDate },
          { userSkills: userResumeSkills }
        );
        const queryRel = calculateQueryRelevance(job, parsedIntent);
        const finalRel = calculateFinalRelevance(queryRel, suitability.suitabilityScore);

        return {
          ...job,
          matchScore: finalRel.finalScore,
          userMatchScore: finalRel.finalScore,
          suitabilityScore: suitability.suitabilityScore,
          rankingMetadata: {
            ...suitability.metadata,
            queryRelevanceScore: queryRel.queryRelevanceScore,
            occupationTier: queryRel.breakdown.occupationTier,
          },
        };
      });
    });

    tracker.timeSync("relevance_sorting", () => {
      scoredJobs.sort((a: any, b: any) => {
        if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
        if (b.suitabilityScore !== a.suitabilityScore) return b.suitabilityScore - a.suitabilityScore;
        const aDate = a.postedAtDate ? new Date(a.postedAtDate).getTime() : 0;
        const bDate = b.postedAtDate ? new Date(b.postedAtDate).getTime() : 0;
        if (bDate !== aDate) return bDate - aDate;
        return b.id.localeCompare(a.id);
      });
    });

    const total = scoredJobs.length;
    const totalPages = Math.ceil(total / limit);
    const data = tracker.timeSync("response_processing", () => scoredJobs.slice((page - 1) * limit, page * limit).map(mapJobListJob));

    return tracker.applyHeaders(NextResponse.json({ success: true, data, total, page, totalPages }));

  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Something went wrong";
    return tracker.applyHeaders(NextResponse.json({ success: false, error: errorMessage }, { status: 500 }));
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
      // Safety: do NOT overwrite valid cache with empty results.
      // A background refresh that returns 0 jobs likely indicates a transient
      // DB issue, not that all jobs were actually deleted.
      const oldCache = await getCachedJobs(cacheKey);
      if (result.data.length === 0 && oldCache && oldCache.data.length > 0) {
        incMetric("writeSkipped");
        console.warn(`[jobs-cache] Background refresh returned 0 jobs for key=${cacheKey.slice(0, 60)}.. — preserving existing cache with ${oldCache.data.length} jobs`);
        return;
      }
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
    // Keep the derived ES search document in sync (no-op when ES disabled; never blocks/throws).
    const { syncJobsToIndexAsync } = await import("@/lib/search/es-index");
    syncJobsToIndexAsync([updatedJob.id]);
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
    // Remove the derived ES search document (no-op when ES disabled; never blocks/throws).
    const { removeJobsFromIndex } = await import("@/lib/search/es-index");
    void removeJobsFromIndex([deletedJob.id]).catch(() => {});
    return NextResponse.json({ success: true, data: { _id: deletedJob.id, title: deletedJob.title, company: deletedJob.company, location: deletedJob.location, salary: deletedJob.salary, description: deletedJob.description, source: deletedJob.source, applyUrl: deletedJob.applyUrl, postedAt: deletedJob.postedAt, postedAtDate: deletedJob.postedAtDate, createdAt: deletedJob.createdAt, updatedAt: deletedJob.updatedAt }, message: "Job deleted successfully" });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to delete job");
  }
}
