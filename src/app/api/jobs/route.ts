import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateJobsQuery } from "@/lib/api-validators";
import { calculateRelevanceScore } from "@/lib/relevance";
import { calculateCandidateSuitability } from "@/lib/candidate-suitability";
import { KNOWN_JOB_PORTAL_PROVIDERS } from "@/lib/source-category";
import { techRoleFallbackScore } from "@/lib/pipeline";
import { dedupeDbJobs } from "@/lib/job-identity";
import { classifyJobDepartment } from "@/lib/departments";
import { getActiveJobWhereClause } from "@/lib/job-freshness";
import { Prisma, Job, JobType, ExperienceLevel, JobSourceCategory } from "@prisma/client";
import { JobsDiagnosticsTracker } from "@/lib/jobs-diagnostics";
import {
  buildJobsCacheKey, getCachedJobs, setCachedJobs,
  getJobsVersion, getSourceVersion,
  trySingleFlightLock, releaseSingleFlightLock, waitForSingleFlight,
  incMetric,
  DEFAULT_JOBS_CACHE_TTL_SECONDS, HARD_EXPIRY_SECONDS,
} from "@/lib/jobs-cache";

// COUNT caching helpers are intentionally NOT imported here (db/api efficiency
// audit): the listing path no longer runs an exact COUNT query. The helpers
// stay exported from jobs-cache for legacy consumers only.
import {
  parseQueryIntent,
  ParsedQueryIntent,
  calculateQueryRelevance,
  calculateFinalRelevance,
  SEARCH_INTENT_STOP_WORDS,
} from "@/lib/taxonomy";
import { expandLocationTerms } from "@/lib/location-aliases";
import { buildStructuredSearchPageSql, type StructuredSearchParams } from "@/lib/search-relevance";
// `hasOutreachEmail` is resolved on the way OUT (one bounded lookup per
// response, served by a short in-process cache), never baked into the jobs cache
// and never carrying an address — see lib/outreach/http.ts.
import { withOutreachAvailability } from "@/lib/outreach/http";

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

// Single centralized cache invalidation for admin/manual job mutations.
// Non-fatal: a failed bump must never abort an already-committed DB write.
async function invalidateJobsCacheForSource(source: string | null | undefined): Promise<void> {
  try {
    const { invalidateJobsCacheAfterMutation } = await import("@/lib/jobs-cache");
    await invalidateJobsCacheAfterMutation({
      careers: source === "careers",
      portals: source !== "careers",
    });
  } catch (invErr: any) {
    console.warn(`[jobs-api] Cache invalidation failed:`, invErr?.message);
  }
}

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
    await invalidateJobsCacheForSource(source ? String(source).slice(0, 50) : null);
    return NextResponse.json({ success: true, data: mapJob(job) }, { status: 201 });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to create job");
  }
}

// ─── Shared helper: build query conditions from search params ───────────────
// ─── GET - Read Jobs ───────────────────────────────────────────────────────
// PERFORMANCE CONTRACT (db/api efficiency audit):
//  - The listing path NEVER runs an exact COUNT query. Pagination is
//    cursor/keyset-based: the page query fetches limit+1 rows and the extra
//    row only signals hasNext. UI shows "Showing relevant opportunities".
//  - Rows are fetched with an explicit narrow column list (never SELECT *):
//    description/requirements/responsibilities/benefits are excluded from
//    list responses; the job detail screen fetches them via /api/jobs?id=.
//  - Deep pages are index seeks (no OFFSET), so page 50 costs ≈ page 1.
export async function GET(req: NextRequest) {
  const tracker = new JobsDiagnosticsTracker("/api/jobs", req);
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    // ── Single job detail (no caching needed) ──────────────────────────
    if (id) {
      const job = await tracker.time("jobs_findUnique", () => prisma.job.findUnique({ 
        where: { id },
        select: {
          id: true, title: true, company: true, companyLogo: true, companyColor: true,
          location: true, locationType: true, salary: true, salaryMin: true, salaryMax: true,
          experience: true, experienceLevel: true, type: true, skills: true, matchScore: true,
          matchedSkill: true, postedAt: true, postedAtDate: true, description: true,
          requirements: true, responsibilities: true, benefits: true, applicants: true,
          featured: true, category: true, source: true, applyUrl: true, sourceId: true,
          sourceUrl: true, city: true, country: true, isRemote: true, jobType: true,
          salaryCurrency: true, salaryPeriod: true, expiresAt: true, fetchedAt: true,
          dedupeHash: true, isActive: true, createdAt: true, updatedAt: true
        }
      }), true);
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
      // Resolve REAL permissions before the cache key: a Pro-only result set
      // must never be stored under (or served from) an anonymous key.
      let allowedSources: string[] | null = ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "glassdoor", "careers", "company_career"];
      let cacheTierSuffix = "anon";
      try {
        const { auth } = await import("@clerk/nextjs/server");
        const authData = await tracker.time("clerk_auth_peek", () => auth());
        if (authData?.userId) {
          const { getOrCreateMongoUser } = await import("@/lib/auth-sync");
          const { getPermittedJobSources } = await import("@/lib/subscription");
          const authUser = await tracker.time("auth_user_lookup", () => getOrCreateMongoUser(), true);
          const perms = authUser ? await tracker.time("subscription_lookup", () => getPermittedJobSources(authUser.id), true) : null;
          if (perms?.isPro) {
            cacheTierSuffix = "pro";
            allowedSources = null;
          } else {
            cacheTierSuffix = "free";
            allowedSources = perms?.allowedSources ?? allowedSources;
          }
        }
      } catch { /* no Clerk → anon/free tier */ }
      const tierKey = cacheTierSuffix === "pro" ? "pro" : `free:${(allowedSources ?? []).slice().sort().join(",")}`;

      const [globalVersion, sourceCat] = await tracker.time("cache_versions_lookup", () => Promise.all([
        getJobsVersion(),
        getSourceVersion(requestedCategory === JobSourceCategory.COMPANY_CAREER ? "careers" : requestedCategory === JobSourceCategory.JOB_PORTAL ? "portals" : "all"),
      ]));
      tracker.incCacheOp(2);

      const isSortOldest = (sortBy as string) === 'oldest' || searchParams.get('order') === 'asc';

      const cursorParam = searchParams.get("cursor") || undefined;
      const cacheKey = buildJobsCacheKey({
        version: globalVersion, sourceVersion: sourceCat,
        source: tierKey, category: rawCategoryParam || "all",
        query: q, location, skills, remote, jobType,
        experience: experienceLevel, datePosted, department,
        sortBy: sortBy as string, order: isSortOldest ? "asc" : "desc",
        page, limit, cursor: cursorParam,
      });

      let cached = await tracker.time("cache_lookup", () => getCachedJobs(cacheKey));
      tracker.incCacheOp(1);
      // Keyset integrity: any fresh/stale entry WITHOUT a definitive hasNext
      // flag (old-format or partial/pre-warm entry) would make clients render
      // this page as "end of results" even when more rows exist. Drop it and
      // fall through to the bounded keyset query (single-flight protected),
      // which recomputes and overwrites it with full hasNext/nextCursor.
      if (cached && typeof cached.hasNext !== "boolean") {
        if (tracker.enabled) console.log(`[jobs-cache] key=${cacheKey.slice(0, 60)}.. drop=missing-hasNext tier=${cacheTierSuffix}`);
        cached = null;
      }
      if (cached) {
        const ageSec = (Date.now() - cached.createdAt) / 1000;
        // Negative cache guard: empty results expire after 60s instead of 6 hours
        const isFresh = (cached.data && cached.data.length > 0)
          ? ageSec < DEFAULT_JOBS_CACHE_TTL_SECONDS
          : ageSec < 60;
        if (isFresh) {
          incMetric("hit");
          if (tracker.enabled) console.log(`[jobs-cache] key=${cacheKey.slice(0, 60)}.. hit=fresh tier=${cacheTierSuffix} src=${source || 'all'} page=${page}`);
          const resp = NextResponse.json({ success: true, data: await withOutreachAvailability(cached.data), hasNext: cached.hasNext, nextCursor: cached.nextCursor, page: cached.page, pageSize: limit });
          resp.headers.set("Cache-Control", "private, no-store");
          resp.headers.set("X-Jobs-Version", globalVersion);
          resp.headers.set("X-Jobs-Source-Version", sourceCat);
          return tracker.applyHeaders(resp);
        }
        if (ageSec < HARD_EXPIRY_SECONDS && cached.data && cached.data.length > 0) {
          incMetric("staleHit");
          if (tracker.enabled) console.log(`[jobs-cache] key=${cacheKey.slice(0, 60)}.. hit=stale tier=${cacheTierSuffix} age=${Math.round(ageSec)}s`);
          fireBackgroundRefresh(cacheKey, async () => {
            // Background refresh re-runs the SAME tier-keyed search (same
            // permissions as the cache key) — results can never leak across
            // permission tiers. Same bounded keyset query as the miss path:
            // no COUNT, limit+1 rows, narrow columns.
            const { pageSql: bgPageSql, makeCursor: bgMakeCursor } = buildStructuredSearchPageSql({
              q, location, skills, remote, jobType, experienceLevel,
              datePosted, postedAfter, category, department,
              source, allowedSources,
              page, limit,
              sortBy: isSortOldest ? "oldest" : "latest",
              order: isSortOldest ? "asc" : "desc",
              parsedIntent,
              cursor: cursorParam,
            });
            const bgRows = await prisma.$queryRaw`${bgPageSql}` as unknown as Record<string, unknown>[];
            const hasNext = bgRows.length > limit;
            const pageRows = bgRows.slice(0, limit);
            const lastRaw = pageRows[pageRows.length - 1];
            const dbJobs = pageRows as unknown as Parameters<typeof mapJobListJob>[0][];
            return {
              data: dbJobs.map(mapJobListJob),
              hasNext,
              nextCursor: hasNext && lastRaw ? bgMakeCursor(lastRaw) : null,
              page,
            };
          });
          const resp = NextResponse.json({ success: true, data: await withOutreachAvailability(cached.data), hasNext: cached.hasNext, nextCursor: cached.nextCursor, page: cached.page, pageSize: limit });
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
          const resp = NextResponse.json({ success: true, data: await withOutreachAvailability(waited.data), hasNext: waited.hasNext, nextCursor: waited.nextCursor, page: waited.page, pageSize: limit });
          resp.headers.set("Cache-Control", "private, no-store");
          resp.headers.set("X-Jobs-Version", globalVersion);
          resp.headers.set("X-Jobs-Source-Version", sourceCat);
          return tracker.applyHeaders(resp);
        }
      }

      // Permissions were already resolved before the cache key (tierKey) —
      // reuse them for the MISS query. No second auth round-trip.
      try {
        const qIntent = parsedIntent;
        const effectiveSortBy = isRelevanceMode ? "relevance" : isSortOldest ? "oldest" : "latest";

        // Structured search: ONE bounded keyset query (no COUNT, no OFFSET)
        // with permission clamping, structured location/remote, canonical skill
        // aliases and weighted relevance ranking. LIMIT limit+1; the extra row
        // only detects hasNext and is stripped below.
        const searchParamsSql: StructuredSearchParams & { cursor?: string } = {
          q, location, skills, remote, jobType, experienceLevel,
          datePosted, postedAfter, category, department,
          source, allowedSources,
          page, limit,
          sortBy: effectiveSortBy,
          order: isSortOldest ? "asc" : "desc",
          parsedIntent: qIntent,
          cursor: cursorParam,
        };
        const { pageSql, makeCursor } = buildStructuredSearchPageSql(searchParamsSql);

        const dbRows = await tracker.time("jobs_keyset_query", async () => {
          const rows = await prisma.$queryRaw`${pageSql}` as unknown as Record<string, unknown>[];
          return rows;
        }, true);

        const hasNext = dbRows.length > limit;
        const pageRows = dbRows.slice(0, limit);
        const lastRaw = pageRows[pageRows.length - 1];
        const nextCursor = hasNext && lastRaw ? makeCursor(lastRaw) : null;

        const jobs = tracker.timeSync("response_processing", () => (pageRows as unknown as Parameters<typeof mapJobListJob>[0][]).map(mapJobListJob));
        // Cache the RAW rows: `hasOutreachEmail` is attached per response below,
        // never stored, so an enrichment run never needs a jobs-cache flush.
        await tracker.time("cache_write", () => setCachedJobs(cacheKey, { data: jobs, hasNext, nextCursor, page, createdAt: Date.now() }));
        tracker.incCacheOp(1);

        const resp = NextResponse.json({ success: true, data: await withOutreachAvailability(jobs), hasNext, nextCursor, page, pageSize: limit });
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
    let allowedSources: string[] | null = null;

    const { getPermittedJobSources } = await import("@/lib/subscription");
    const permissionsPromise = authUser
      ? tracker.time("subscription_lookup", () => getPermittedJobSources(authUser.id), true)
      : Promise.resolve({ isPro: false, allowedSources: ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "glassdoor", "careers", "company_career"] as string[] | null });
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
      void permissionsResult.isPro;
      allowedSources = permissionsResult.allowedSources;
    } else {
      allowedSources = ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "glassdoor", "careers", "company_career"];
    }

    // ── Resolve user skills (for personalized scoring) ─────────────────
    let userResumeSkills: string[] = [];
    if (userProfile && userProfile.skills.length > 0) {
      userResumeSkills = userProfile.skills.map((s) => s.name);
    }
    if (userResumeSkills.length === 0 && skills) {
      userResumeSkills = skills.split(",").map((s) => s.trim()).filter(Boolean);
    }

    // ── Relevance mode (search: relevance-ranked, DB-side) ────────────
    // Same bounded keyset contract: no COUNT, LIMIT limit+1, narrow columns.
    // Page slicing happens in JS only over the ≤limit+1 fetched rows (never a
    // full result set — see audit rule 28).
    const { pageSql: relPageSql, makeCursor: relMakeCursor } = buildStructuredSearchPageSql({
      q, location, skills, remote, jobType, experienceLevel,
      datePosted, postedAfter, category, department,
      source, allowedSources,
      page, limit,
      sortBy: "relevance",
      order: "desc",
      parsedIntent,
      // Relevance mode is cursor-paginated too: page 2+ MUST continue after
      // page 1's last row (the route no longer supports OFFSET, so without
      // the cursor every page would repeat page 1's rows).
      cursor: searchParams.get("cursor") || undefined,
    });
    const relRows = await tracker.time("relevance_page_query", async () => (prisma.$queryRaw`${relPageSql}` as unknown as Record<string, unknown>[]), true);
    const relHasNext = relRows.length > limit;
    const relPageRows = relRows.slice(0, limit);
    const relLastRaw = relPageRows[relPageRows.length - 1];
    const relNextCursor = relHasNext && relLastRaw ? relMakeCursor(relLastRaw) : null;
    const deduped = tracker.timeSync("relevance_dedupe", () => {
      const { unique } = dedupeDbJobs(relPageRows as unknown as Parameters<typeof dedupeDbJobs>[0]);
      return unique;
    });

    const scoredJobs = tracker.timeSync("relevance_scoring", () => {
      return deduped.map((job: any) => {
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

    const data = tracker.timeSync("response_processing", () => scoredJobs.map(mapJobListJob));

    return tracker.applyHeaders(NextResponse.json({ success: true, data: await withOutreachAvailability(data), hasNext: relHasNext, nextCursor: relNextCursor, page, pageSize: limit }));

  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Something went wrong";
    return tracker.applyHeaders(NextResponse.json({ success: false, error: errorMessage }, { status: 500 }));
  }
}

// ─── Background refresh helper (fire-and-forget, single-flight protected) ──
function fireBackgroundRefresh(
  cacheKey: string,
  fetchFn: () => Promise<{ data: any[]; hasNext: boolean; nextCursor: string | null; page: number }>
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
      await setCachedJobs(cacheKey, { data: result.data, hasNext: result.hasNext, nextCursor: result.nextCursor, page: result.page, createdAt: Date.now() });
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
    await invalidateJobsCacheForSource(updatedJob.source);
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
    await invalidateJobsCacheForSource(deletedJob.source);
    return NextResponse.json({ success: true, data: { _id: deletedJob.id, title: deletedJob.title, company: deletedJob.company, location: deletedJob.location, salary: deletedJob.salary, description: deletedJob.description, source: deletedJob.source, applyUrl: deletedJob.applyUrl, postedAt: deletedJob.postedAt, postedAtDate: deletedJob.postedAtDate, createdAt: deletedJob.createdAt, updatedAt: deletedJob.updatedAt }, message: "Job deleted successfully" });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to delete job");
  }
}
