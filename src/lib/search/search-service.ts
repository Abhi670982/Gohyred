/**
 * Search service: the /api/jobs fast path backed by Elasticsearch.
 *
 * Flow: validate → resolve source permissions → Redis GET (tier-keyed)
 *        → HIT: return
 *        → MISS: ONE Elasticsearch search → Redis SET → response
 *        → ES failure/unavailable: bounded legacy Postgres fallback
 *          (free-tier sources + standard LIMIT, never a 30k scan)
 *
 * Permission-tier correctness:
 * - Real permissions are resolved BEFORE the cache key is built, so a Pro-only
 *   result set can never be stored under (or served from) an anonymous key.
 * - The permission-clamped source list is also a hard ES filter (filter
 *   context), so score can never promote a non-entitled source.
 * - ES unavailability degrades to the bounded legacy path — never an unbounded
 *   DB-wide scan — and the legacy path stays fully available behind the
 *   ELASTICSEARCH_ENABLED flag.
 */

import { prisma } from "@/lib/prisma";
import { JobSourceCategory, Prisma } from "@prisma/client";
import { getActiveJobWhereClause } from "@/lib/job-freshness";
import { parseQueryIntent, type ParsedQueryIntent } from "@/lib/taxonomy";
import { LIGHT_JOB_LIST_SELECT } from "@/lib/pipeline";
import {
  buildJobsCacheKey, getCachedJobs, setCachedJobs,
  trySingleFlightLock, releaseSingleFlightLock, waitForSingleFlight,
  getJobsVersion, getSourceVersion,
  incMetric, DEFAULT_JOBS_CACHE_TTL_SECONDS, HARD_EXPIRY_SECONDS,
} from "@/lib/jobs-cache";
import { buildEsSearch, type EsSearchParams } from "./es-query";
// NOTE: es-client is imported dynamically at its call sites (never statically
// here) so test processes importing this module do not pull in the server-only
// client module.

// ─── Response mapping (identical shape to the legacy path's mapJobListJob) ──

/** Maps an ES `_source` document to the exact response shape the Jobs UI expects. */
function mapEsHit(hit: { _source: Record<string, unknown> }): Record<string, unknown> {
  const s = hit._source;
  const type = typeof s.type === "string" ? s.type : "full_time";
  return {
    _id: s.id,
    title: s.title,
    company: s.company,
    companyLogo: s.companyLogo,
    companyColor: s.companyColor,
    location: s.location,
    locationType: s.locationType,
    salary: s.salary,
    experience: s.experience,
    type: type === "full_time" ? "full-time" : type === "part_time" ? "part-time" : type,
    skills: Array.isArray(s.skills) ? s.skills : [],
    matchScore: typeof s.matchScore === "number" ? s.matchScore : 80,
    postedAt: s.postedText,
    postedAtDate: s.postedAtDate,
    featured: s.featured === true,
    source: s.source,
    sourceCategory: s.sourceCategory,
    applyUrl: s.applyUrl,
  };
}

// ─── Legacy bounded fallback (mirrors the anon branch of the legacy path) ───

const ANON_FALLBACK_SOURCES = [
  "linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "careers", "company_career",
] as string[];

/**
 * Bounded fallback when ES is enabled but unavailable/failing.
 * Deliberately restricted to the free-tier source list and the standard
 * LIMIT/page so the fallback can never become a 30k-job DB scan.
 * Pro users temporarily see the free source set during ES incidents — a
 * correctness-preserving degradation, not an entitlement leak.
 */
export async function runBoundedFallback(
  params: {
    q: string; source: string; location: string; jobType: string;
    experienceLevel: string; remote: string; skills: string; postedAfter: string;
    category: string; department: string; datePosted: string;
    requestedSources: string[]; requestedCategory: JobSourceCategory | null;
    rawCategoryParam: string; parsedIntent?: ParsedQueryIntent;
    page: number; limit: number;
    sortBy: string; order: "asc" | "desc";
  }
): Promise<{ data: Record<string, unknown>[]; total: number; page: number; totalPages: number }> {
  const PORTAL_SOURCES = ["linkedin", "indeed", "naukri", "wellfound", "internshala", "foundit", "glassdoor"];
  const andConditions: Prisma.JobWhereInput[] = [];

  // Source category (legacy null-sourceCategory handling)
  if (params.rawCategoryParam === "COMPANY_CAREER" || params.rawCategoryParam === "CAREERS") {
    andConditions.push({
      OR: [
        { sourceCategory: JobSourceCategory.COMPANY_CAREER },
        { AND: [{ source: "careers" }, { sourceCategory: null }] },
      ],
    });
  } else if (params.rawCategoryParam === "JOB_PORTAL" || params.rawCategoryParam === "PORTAL") {
    andConditions.push({
      OR: [
        { sourceCategory: JobSourceCategory.JOB_PORTAL },
        { AND: [{ source: { in: PORTAL_SOURCES } }, { sourceCategory: null }] },
      ],
    });
  }

  // Permission clamp: free tier only (hard filter)
  if (params.source) {
    const requested = params.source.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    const valid = requested.filter((s) => ANON_FALLBACK_SOURCES.includes(s));
    andConditions.push({ source: { in: valid.length > 0 ? valid : ANON_FALLBACK_SOURCES } });
  } else {
    andConditions.push({ source: { in: ANON_FALLBACK_SOURCES } });
  }

  // Location (structured fields, alias-expanded)
  const locIntent = params.location || params.parsedIntent?.location || "";
  if (locIntent) {
    const loc = locIntent.trim();
    const { expandLocationTerms } = await import("@/lib/location-aliases");
    const locTerms = expandLocationTerms(loc);
    const locOr: Prisma.JobWhereInput[] = [];
    for (const term of locTerms) {
      locOr.push(
        { location: { contains: term, mode: "insensitive" } },
        { city: { contains: term, mode: "insensitive" } },
        { country: { contains: term, mode: "insensitive" } }
      );
    }
    andConditions.push({ OR: locOr });
  }

  if (params.jobType) {
    const types = params.jobType.split(",").map((t) => t.trim().toLowerCase());
    const mapped = types.map((t) => (t === "full-time" ? "full_time" : t === "part-time" ? "part_time" : t));
    andConditions.push({ OR: [{ type: { in: mapped as never } }, { jobType: { in: types } }] });
  }

  if (params.experienceLevel) {
    const levels = params.experienceLevel.split(",").map((l) => l.trim().toLowerCase());
    andConditions.push({ experienceLevel: { in: levels as never } });
  }

  if (params.department) {
    const departments = params.department.split(",").map((d) => d.trim().toUpperCase()).filter(Boolean);
    if (departments.length === 1) andConditions.push({ department: departments[0] });
    else if (departments.length > 1) andConditions.push({ department: { in: departments } });
  }

  if (params.remote === "true") {
    andConditions.push({
      OR: [
        { isRemote: true },
        { locationType: "remote" },
        { location: { contains: "remote", mode: "insensitive" } },
      ],
    });
  }

  if (params.skills) {
    const skillList = params.skills.split(",").map((s) => s.trim()).filter(Boolean);
    if (skillList.length > 0) {
      const variations: string[] = [];
      for (const skill of skillList) {
        variations.push(skill, skill.toLowerCase(), skill.toUpperCase());
        variations.push(skill.charAt(0).toUpperCase() + skill.slice(1).toLowerCase());
      }
      andConditions.push({ skills: { hasSome: Array.from(new Set(variations)) } });
    }
  }

  let dateLimit: Date | null = null;
  if (params.datePosted) {
    const d = new Date();
    if (params.datePosted === "24h") d.setHours(d.getHours() - 24);
    else if (params.datePosted === "3d") d.setDate(d.getDate() - 3);
    else if (params.datePosted === "7d") d.setDate(d.getDate() - 7);
    else if (params.datePosted === "30d") d.setDate(d.getDate() - 30);
    dateLimit = d;
  } else if (params.postedAfter) {
    const parsed = new Date(params.postedAfter);
    if (!isNaN(parsed.getTime())) dateLimit = parsed;
  }
  if (dateLimit) {
    andConditions.push({ postedAtDate: { gte: dateLimit, lte: new Date(Date.now() + 5 * 60 * 1000) } });
  }

  if (params.category) {
    andConditions.push({ category: { contains: params.category, mode: "insensitive" } });
  }

  andConditions.push(getActiveJobWhereClause());

  const where = { AND: andConditions };
  const orderBy: Prisma.JobOrderByWithRelationInput[] =
    params.sortBy === "oldest" || params.order === "asc"
      ? [{ postedAtDate: { sort: "asc", nulls: "last" } }, { id: "asc" }]
      : [{ postedAtDate: { sort: "desc", nulls: "last" } }, { id: "desc" }];

  const [total, dbJobs] = await Promise.all([
    prisma.job.count({ where }),
    prisma.job.findMany({
      where,
      select: LIGHT_JOB_LIST_SELECT,
      orderBy,
      skip: (params.page - 1) * params.limit,
      take: params.limit,
    }),
  ]);

  const effectiveTotal = Math.max(total, dbJobs.length);
  const data = dbJobs.map((j) => {
    const type = j.type as string | null;
    return {
      _id: j.id,
      title: j.title,
      company: j.company,
      companyLogo: j.companyLogo,
      companyColor: j.companyColor,
      location: j.location,
      locationType: j.locationType,
      salary: j.salary,
      experience: j.experience,
      type: type === "full_time" ? "full-time" : type === "part_time" ? "part-time" : type,
      skills: j.skills,
      matchScore: j.matchScore,
      postedAt: j.postedAt,
      postedAtDate: j.postedAtDate,
      featured: j.featured,
      source: j.source,
      sourceCategory: j.sourceCategory,
      applyUrl: j.applyUrl,
    } as Record<string, unknown>;
  });

  return { data, total: effectiveTotal, page: params.page, totalPages: Math.max(1, Math.ceil(effectiveTotal / params.limit)) };
}

// ─── ES-backed search execution ─────────────────────────────────────────────

/**
 * Execute ONE Elasticsearch search and map to the legacy response shape.
 * Throws on ES failure (caller decides fallback).
 */
export async function executeEsSearch(p: EsSearchParams): Promise<{
  data: Record<string, unknown>[];
  total: number;
  page: number;
  totalPages: number;
}> {
  const { getEsClient, ES_INDEX, trackedEsCall } = await import("./es-client");
  const client = getEsClient();
  if (!client) throw new Error("Elasticsearch not configured");

  const body = buildEsSearch(p);
  const resp = await trackedEsCall("search", () =>
    client.search({ index: ES_INDEX, body })
  );

  // track_total_hits is always set → hits.total.value is the exact total.
  const typed = resp as unknown as {
    hits: { total?: { value: number }; hits?: { _source: Record<string, unknown> }[] };
  };
  const total = Number(typed.hits?.total?.value ?? 0);
  const hits = typed.hits?.hits ?? [];

  return {
    data: hits.map(mapEsHit),
    total,
    page: p.page,
    totalPages: Math.max(1, Math.ceil(total / p.limit)),
  };
}

// ─── Fast-path orchestration (called from GET /api/jobs) ────────────────────

export interface EsFastPathParams {
  q: string;
  source: string;
  location: string;
  jobType: string;
  experienceLevel: string;
  remote: string;
  skills: string;
  postedAfter: string;
  category: string;
  department: string;
  datePosted: string;
  rawCategoryParam: string;
  requestedSources: string[];
  requestedCategory: JobSourceCategory | null;
  /** "anon" | "pro" — Clerk peek tier (optimistic; verified below). */
  cacheTier: "anon" | "pro";
  /** Sort as validated ("latest" | "oldest" | "relevance"). */
  sortBy: string;
  order: "asc" | "desc";
  page: number;
  limit: number;
  tracker: {
    time<T>(name: string, fn: () => Promise<T>, throwOnError?: boolean): Promise<T>;
    incCacheOp(n: number): void;
  };
}

/**
 * Try the full ES fast path for a listing request.
 * Returns null when the caller should fall back to the legacy path
 * (ES disabled, ES unavailable, or internal error).
 */
export async function tryEsFastPath(
  p: EsFastPathParams
): Promise<{ data: Record<string, unknown>[]; total: number; page: number; totalPages: number } | null> {
  const parsedIntent: ParsedQueryIntent | undefined = p.q ? parseQueryIntent(p.q) : undefined;

  // ── 1. Resolve real permissions BEFORE the cache key (tier isolation) ──
  let allowedSources: string[] | null = ANON_FALLBACK_SOURCES;
  let tier = p.cacheTier;
  try {
    const { getOrCreateMongoUser } = await import("@/lib/auth-sync");
    const { getPermittedJobSources } = await import("@/lib/subscription");
    const authUser = await p.tracker.time("auth_user_lookup", () => getOrCreateMongoUser(), true);
    if (authUser) {
      const perms = await p.tracker.time("subscription_lookup", () => getPermittedJobSources(authUser.id), true);
      tier = perms.isPro ? "pro" : "anon";
      allowedSources = perms.isPro ? null : perms.allowedSources;
    } else {
      tier = "anon";
    }
  } catch {
    tier = "anon";
    allowedSources = ANON_FALLBACK_SOURCES;
  }

  // ── 2. Versions + tier-isolated cache key ──
  const [globalVersion, sourceCat] = await p.tracker.time("cache_versions_lookup", () =>
    Promise.all([getJobsVersion(), getSourceVersion(
      p.requestedCategory === JobSourceCategory.COMPANY_CAREER ? "careers"
        : p.requestedCategory === JobSourceCategory.JOB_PORTAL ? "portals" : "all"
    )])
  );
  p.tracker.incCacheOp(2);

  const { ES_CACHE_VERSION } = await import("./es-client");
  const cacheKey = buildJobsCacheKey({
    version: `es-${ES_CACHE_VERSION}-${globalVersion}`,
    sourceVersion: sourceCat,
    source: tier === "pro" ? "pro" : `free:${(allowedSources ?? []).slice().sort().join(",")}`,
    category: p.rawCategoryParam || "all",
    query: p.q, location: p.location, skills: p.skills,
    remote: p.remote, jobType: p.jobType,
    experience: p.experienceLevel, datePosted: p.datePosted, department: p.department,
    sortBy: p.sortBy, order: p.order,
    page: p.page, limit: p.limit,
  });

  // ── 3. Redis fast path ──
  const cached = await p.tracker.time("cache_lookup", () => getCachedJobs(cacheKey));
  p.tracker.incCacheOp(1);
  if (cached) {
    const ageSec = (Date.now() - cached.createdAt) / 1000;
    const isFresh = cached.data && cached.data.length > 0 ? ageSec < DEFAULT_JOBS_CACHE_TTL_SECONDS : ageSec < 60;
    if (isFresh) {
      incMetric("hit");
      const effectiveTotal = Math.max(cached.total, (cached.data || []).length);
      return { data: cached.data, total: effectiveTotal, page: cached.page, totalPages: Math.ceil(effectiveTotal / p.limit) || cached.totalPages };
    }
    if (ageSec < HARD_EXPIRY_SECONDS && cached.data && cached.data.length > 0) {
      incMetric("staleHit");
      fireEsRefresh(cacheKey, p, allowedSources, parsedIntent);
      const effectiveTotal = Math.max(cached.total, (cached.data || []).length);
      return { data: cached.data, total: effectiveTotal, page: cached.page, totalPages: Math.ceil(effectiveTotal / p.limit) || cached.totalPages };
    }
  }

  // ── 4. MISS → single-flight → ONE ES search ──
  incMetric("miss");
  const lockResult = await p.tracker.time("lock_acquire", () => trySingleFlightLock(cacheKey));
  p.tracker.incCacheOp(1);
  if (!lockResult.acquired) {
    const waited = await p.tracker.time("single_flight_wait", () => waitForSingleFlight(cacheKey, lockResult.lockKey));
    if (waited) {
      incMetric("hit");
      const effectiveTotal = Math.max(waited.total, (waited.data || []).length);
      return { data: waited.data, total: effectiveTotal, page: waited.page, totalPages: Math.ceil(effectiveTotal / p.limit) || waited.totalPages };
    }
    // Lock holder failed/timed out → proceed to ES ourselves.
  }

  try {
    const result = await p.tracker.time("es_search", () =>
      executeEsSearch({
        q: p.q, location: p.location, skills: p.skills, remote: p.remote,
        jobType: p.jobType, experienceLevel: p.experienceLevel,
        datePosted: p.datePosted, postedAfter: p.postedAfter,
        category: p.rawCategoryParam, department: p.department,
        source: p.source, allowedSources,
        requestedSources: p.requestedSources,
        page: p.page, limit: p.limit,
        sortBy: p.sortBy, order: p.order,
        parsedIntent,
      })
    );

    await setCachedJobs(cacheKey, {
      data: result.data, total: result.total, page: result.page,
      totalPages: result.totalPages, createdAt: Date.now(),
    }, DEFAULT_JOBS_CACHE_TTL_SECONDS);
    releaseSingleFlightLock(lockResult.lockKey).catch(() => {});
    return result;
  } catch (err) {
    releaseSingleFlightLock(lockResult.lockKey).catch(() => {});
    if (process.env.NODE_ENV !== "production") {
      console.warn("[es-fast-path] ES unavailable, falling back:", err instanceof Error ? err.message.slice(0, 120) : err);
    }
    return null; // caller falls back to the bounded legacy path
  }
}

function fireEsRefresh(
  cacheKey: string,
  p: EsFastPathParams,
  allowedSources: string[] | null,
  parsedIntent?: ParsedQueryIntent
): void {
  // Fire-and-forget background revalidation; never blocks the response.
  void executeEsSearch({
    q: p.q, location: p.location, skills: p.skills, remote: p.remote,
    jobType: p.jobType, experienceLevel: p.experienceLevel,
    datePosted: p.datePosted, postedAfter: p.postedAfter,
    category: p.rawCategoryParam, department: p.department,
    source: p.source, allowedSources,
    requestedSources: p.requestedSources,
    page: p.page, limit: p.limit,
    sortBy: p.sortBy, order: p.order,
    parsedIntent,
  })
    .then((result) => setCachedJobs(cacheKey, {
      data: result.data, total: result.total, page: result.page,
      totalPages: result.totalPages, createdAt: Date.now(),
    }, DEFAULT_JOBS_CACHE_TTL_SECONDS))
    .catch(() => {});
}
