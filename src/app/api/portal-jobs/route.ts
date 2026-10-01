import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Prisma, JobType, ExperienceLevel, JobSourceCategory } from "@prisma/client";
import { dedupeDbJobs } from "@/lib/job-identity";
import { LIGHT_JOB_LIST_SELECT } from "@/lib/pipeline";
import {
  getCachedJobs, setCachedJobs,
  getJobsVersion, getSourceVersion,
  trySingleFlightLock, releaseSingleFlightLock, waitForSingleFlight,
  incMetric,
  DEFAULT_JOBS_CACHE_TTL_SECONDS, HARD_EXPIRY_SECONDS,
} from "@/lib/jobs-cache";
import {
  parseQueryIntent,
  ParsedQueryIntent,
  SEARCH_INTENT_STOP_WORDS,
} from "@/lib/taxonomy";
import { expandLocationTerms } from "@/lib/location-aliases";
import { withOutreachAvailability } from "@/lib/outreach/http";
import {
  decodePortalCursor,
  buildPortalKeysetWhere,
  derivePortalPage,
  buildPortalNextCursor,
  type PortalCursor,
} from "@/lib/portal-pagination";

export const dynamic = "force-dynamic";

/**
 * Exact column projection for portal list rows — derived from the DTO mapping
 * in fetchPortalJobsFromDB. Excludes description/requirements (the portal DTO
 * never reads them) and other fields the DTO drops, unlike the shared
 * LIGHT_JOB_LIST_SELECT which retains them for careers scoring.
 */
const PORTAL_JOB_DTO_SELECT = {
  ...LIGHT_JOB_LIST_SELECT,
  description: false,
  requirements: false,
  // DTO-discarded fields (mapped DTO uses only id, sourceId, source,
  // sourceUrl, applyUrl, title, company, companyLogo, location, isRemote,
  // type, experienceLevel, salary*, postedAtDate, skills):
  companyColor: false,
  experience: false,
  matchScore: false,
  matchedSkill: false,
  postedAt: false,
  applicants: false,
  featured: false,
  category: false,
  city: false,
  country: false,
  jobType: false,
  salaryCurrency: false,
  salaryPeriod: false,
  expiresAt: false,
  fetchedAt: false,
  dedupeHash: false,
  isActive: false,
  createdAt: false,
  updatedAt: false,
} as const;

/** Portal counts cache — separate cache for tab badge counts */
const PORTAL_COUNTS_KEY = "jobs:portal-counts";
const PORTAL_COUNTS_TTL = 900; // 15 minutes — tab badges tolerate staleness; reduces groupBy frequency 3×

interface PortalCountsEntry {
  portalCounts: Record<string, number>;
  createdAt: number;
}

let devPortalCountsEntry: { entry: PortalCountsEntry; expiresAt: number } | null = null;

async function getCachedPortalCounts(): Promise<PortalCountsEntry | null> {
  const { getRedisClient } = await import("@/lib/redis");
  const redis = getRedisClient();
  if (!redis) {
    if (devPortalCountsEntry && Date.now() < devPortalCountsEntry.expiresAt) {
      return devPortalCountsEntry.entry;
    }
    return null;
  }
  try {
    const raw = await redis.get(PORTAL_COUNTS_KEY);
    if (!raw) {
      if (devPortalCountsEntry && Date.now() < devPortalCountsEntry.expiresAt) {
        return devPortalCountsEntry.entry;
      }
      return null;
    }
    return JSON.parse(raw) as PortalCountsEntry;
  } catch {
    if (devPortalCountsEntry && Date.now() < devPortalCountsEntry.expiresAt) {
      return devPortalCountsEntry.entry;
    }
    return null;
  }
}

async function setCachedPortalCounts(entry: PortalCountsEntry): Promise<void> {
  devPortalCountsEntry = { entry, expiresAt: Date.now() + PORTAL_COUNTS_TTL * 1000 };
  const { getRedisClient } = await import("@/lib/redis");
  const redis = getRedisClient();
  if (!redis) return;
  try {
    await redis.set(PORTAL_COUNTS_KEY, JSON.stringify(entry), "EX", PORTAL_COUNTS_TTL);
  } catch {}
}

/**
 * Build a normalized cache key for portal-jobs queries.
 * Source is always included — no collision between LinkedIn vs Indeed.
 */
function buildPortalCacheKey(params: {
  version: string;
  sourceVersion: string;
  portal: string;
  keyword: string;
  location: string;
  jobType: string;
  experience: string;
  remote: string;
  datePosted: string;
  skills: string;
  page: number;
  limit: number;
  /** Opaque keyset cursor — differentiates continuation pages in the cache. */
  cursor?: string;
}): string {
  const NORM_RE = /[^a-z0-9_\-]/g;
  const WS_RE = /\s+/g;
  const norm = (s: string) => {
    if (!s) return "_";
    return s.toLowerCase().trim().replace(WS_RE, "_").replace(NORM_RE, "") || "_";
  };
  // Cursor is hashed to a short stable suffix (it can be long base64url).
  const cursorSuffix = params.cursor
    ? `:c${require("crypto").createHash("sha1").update(params.cursor).digest("hex").slice(0, 12)}`
    : "";
  return `portal:t1:v${params.version}:sv${params.sourceVersion}:${norm(params.portal)}:${norm(params.keyword)}:${norm(params.location)}:${norm(params.jobType)}:${norm(params.experience)}:${params.remote === "true" ? "r" : "_"}:${norm(params.datePosted)}:${norm(params.skills)}:p${params.page}:l${params.limit}${cursorSuffix}`;
}

import { JobsDiagnosticsTracker } from "@/lib/jobs-diagnostics";

export async function GET(req: NextRequest) {
  const tracker = new JobsDiagnosticsTracker("/api/portal-jobs", req);
  try {
    const tPrisma0 = performance.now();
    void prisma.job;
    tracker.record("prisma_resolution", performance.now() - tPrisma0);

    const tParam0 = performance.now();
    const { searchParams } = new URL(req.url);

    const portal = searchParams.get("portal") || "all";
    const keyword = searchParams.get("keyword") || searchParams.get("query") || "";
    const parsedIntent = keyword ? parseQueryIntent(keyword) : undefined;
    const location = searchParams.get("location") || "";
    const jobTypeParam = searchParams.get("jobType") || searchParams.get("employmentType") || "";
    const expParam = searchParams.get("experienceLevel") || searchParams.get("experience") || "";
    const remoteParam = searchParams.get("remote") || "";
    const datePostedParam = searchParams.get("datePosted") || searchParams.get("postedAfter") || "";
    const skillsParam = searchParams.get("skills") || "";

    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.max(1, Math.min(50, parseInt(searchParams.get("limit") || "10", 10)));
    tracker.record("query_param_processing", performance.now() - tParam0);

    // ════════════════════════════════════════════════════════════════════
    // CACHE-FIRST — check Redis BEFORE any auth or DB work.
    // ════════════════════════════════════════════════════════════════════
    const [globalVersion, portalsVersion] = await tracker.time("cache_versions_lookup", () => Promise.all([
      getJobsVersion(),
      getSourceVersion("portals"),
    ]));
    tracker.incCacheOp(2);

    const portalCursorParam = searchParams.get("cursor") || "";

    // Start the portal-counts lookup NOW so its Redis round trip overlaps the
    // entry GET below. Previously the hit paths awaited counts AFTER the entry
    // lookup resolved — a third sequential ~60 ms RTT (remote Redis) on every
    // cache hit. Awaiting this promise only at response-build time turns 3
    // sequential RTTs into 2 overlapping ones. On a miss the promise resolves
    // harmlessly; fetchPortalJobsFromDB() re-reads counts on its own.
    const countsEntryPromise = getCachedPortalCounts();

    const cacheKey = buildPortalCacheKey({
      version: globalVersion, sourceVersion: portalsVersion,
      portal, keyword, location, jobType: jobTypeParam, experience: expParam,
      remote: remoteParam, datePosted: datePostedParam, skills: skillsParam,
      page, limit, cursor: portalCursorParam || undefined,
    });

    const cached = await tracker.time("redis_cache_lookup", () => getCachedJobs(cacheKey));
    tracker.incCacheOp(1);
    if (cached) {
      const ageSec = (Date.now() - cached.createdAt) / 1000;
      if (ageSec < DEFAULT_JOBS_CACHE_TTL_SECONDS) {
        incMetric("hit");
        tracker.setCacheState("FRESH_HIT");
        console.log(`[portal-cache] key=${cacheKey.slice(0, 60)}.. hit=fresh portal=${portal} page=${page}`);

        // Also serve cached portal counts if available (already in flight —
        // started before the entry lookup so both Redis reads overlapped)
        const tCounts0 = performance.now();
        const countsEntry = await countsEntryPromise;
        tracker.record("portal_counts_cache", performance.now() - tCounts0);
        const portalCounts = countsEntry?.portalCounts || buildDefaultPortalCounts();

        const tResp0 = performance.now();
        // `hasOutreachEmail` is attached per response (see lib/outreach/http.ts):
        // one bounded lookup, boolean only, never cached with the rows.
        const outreachJobs = await withOutreachAvailability(cached.data);
        const resp = NextResponse.json({
          success: true, portal, keyword, location, page, limit,
          hasNext: cached.hasNext ?? false, nextCursor: cached.nextCursor ?? null,
          portalCounts,
          data: outreachJobs, jobs: outreachJobs,
        });
        // Version headers let the client discard stale snapshots after a
        // crawler bump; no-store keeps the browser from masking new jobs.
        resp.headers.set("Cache-Control", "private, no-store");
        resp.headers.set("X-Jobs-Version", globalVersion);
        resp.headers.set("X-Jobs-Source-Version", portalsVersion);
        tracker.record("response_serialization", performance.now() - tResp0);
        return tracker.applyHeaders(resp);
      }
      if (ageSec < HARD_EXPIRY_SECONDS) {
        incMetric("staleHit");
        tracker.setCacheState("STALE_HIT");
        console.log(`[portal-cache] key=${cacheKey.slice(0, 60)}.. hit=stale portal=${portal} age=${Math.round(ageSec)}s`);

        // Return stale + background refresh
        firePortalBackgroundRefresh(cacheKey, async () => {
          return fetchPortalJobsFromDB({ portal, keyword, location, jobTypeParam, expParam, remoteParam, datePostedParam, skillsParam, page, limit, cursor: portalCursorParam || null, parsedIntent });
        });

        const tCounts0 = performance.now();
        const countsEntry = await getCachedPortalCounts();
        tracker.record("portal_counts_cache", performance.now() - tCounts0);
        const portalCounts = countsEntry?.portalCounts || buildDefaultPortalCounts();

        const tResp0 = performance.now();
        const outreachJobs = await withOutreachAvailability(cached.data);
        const resp = NextResponse.json({
          success: true, portal, keyword, location, page, limit,
          hasNext: cached.hasNext ?? false, nextCursor: cached.nextCursor ?? null,
          portalCounts,
          data: outreachJobs, jobs: outreachJobs,
        });
        resp.headers.set("Cache-Control", "private, no-store");
        resp.headers.set("X-Jobs-Version", globalVersion);
        resp.headers.set("X-Jobs-Source-Version", portalsVersion);
        tracker.record("response_serialization", performance.now() - tResp0);
        return tracker.applyHeaders(resp);
      }
    }

    // CACHE MISS — single-flight protected
    incMetric("miss");
    tracker.setCacheState("CACHE_MISS");
    console.log(`[portal-cache] key=${cacheKey.slice(0, 60)}.. miss portal=${portal} page=${page}`);
    const lockResult = await tracker.time("lock_acquisition", () => trySingleFlightLock(cacheKey));
    tracker.incCacheOp(1);
    if (!lockResult.acquired) {
      const waited = await tracker.time("single_flight_wait", () => waitForSingleFlight(cacheKey, lockResult.lockKey));
      if (waited) {
        incMetric("hit");
        const tCounts0 = performance.now();
        const countsEntry = await countsEntryPromise;
        tracker.record("portal_counts_cache", performance.now() - tCounts0);
        const portalCounts = countsEntry?.portalCounts || buildDefaultPortalCounts();
        const tResp0 = performance.now();
        const outreachJobs = await withOutreachAvailability(waited.data);
        const resp = NextResponse.json({
          success: true, portal, keyword, location, page, limit,
          hasNext: waited.hasNext ?? false, nextCursor: waited.nextCursor ?? null,
          portalCounts,
          data: outreachJobs, jobs: outreachJobs,
        });
        resp.headers.set("Cache-Control", "private, no-store");
        resp.headers.set("X-Jobs-Version", globalVersion);
        resp.headers.set("X-Jobs-Source-Version", portalsVersion);
        tracker.record("response_serialization", performance.now() - tResp0);
        return tracker.applyHeaders(resp);
      }
    }

    // Now we need auth for subscription gating
    try {
      const tAuth0 = performance.now();
      const { auth } = await import("@clerk/nextjs/server");
      const authSession = await auth();
      let user = null;
      if (authSession?.userId) {
        user = await prisma.user.findUnique({ where: { clerkId: authSession.userId } });
      }
      tracker.record("auth_user_resolution", performance.now() - tAuth0, true);

      let allowedSources: string[] | null = null;
      if (user) {
        const { getPermittedJobSources } = await import("@/lib/subscription");
        const permRes = await tracker.time("subscription_lookup", () => getPermittedJobSources(user.id), true);
        allowedSources = permRes.allowedSources;
      }

      const result = await fetchPortalJobsFromDB({
        portal, keyword, location, jobTypeParam, expParam, remoteParam,
        datePostedParam, skillsParam, page, limit,
        cursor: portalCursorParam || null,
        allowedSources,
        tracker,
        parsedIntent,
        countsPromise: countsEntryPromise,
      });

      // Cache the result
      await tracker.time("cache_write", () => setCachedJobs(cacheKey, {
        data: result.data,
        hasNext: result.hasNext,
        nextCursor: result.nextCursor,
        page,
        createdAt: Date.now(),
      }));
      tracker.incCacheOp(1);

      // Cache portal counts separately (short TTL)
      if (result.portalCounts) {
        await tracker.time("portal_counts_cache_write", () => setCachedPortalCounts({
          portalCounts: result.portalCounts!,
          createdAt: Date.now(),
        }));
        tracker.incCacheOp(1);
      }

      const tResp0 = performance.now();
      const outreachJobs = await withOutreachAvailability(result.data);
      const resp = NextResponse.json({
        success: true, portal, keyword, location, page, limit,
        hasNext: result.hasNext, nextCursor: result.nextCursor,
        portalCounts: result.portalCounts || buildDefaultPortalCounts(),
        data: outreachJobs, jobs: outreachJobs,
      });
      resp.headers.set("Cache-Control", "private, no-store");
      resp.headers.set("X-Jobs-Version", globalVersion);
      resp.headers.set("X-Jobs-Source-Version", portalsVersion);
      tracker.record("response_serialization", performance.now() - tResp0);
      return tracker.applyHeaders(resp);
    } finally {
      await releaseSingleFlightLock(lockResult.lockKey);
    }
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Internal error";
    return tracker.applyHeaders(NextResponse.json({ success: false, error: msg }, { status: 500 }));
  }
}

// ─── Background refresh helper for portal cache ──────────────────────────────
function firePortalBackgroundRefresh(
  cacheKey: string,
  fetchFn: () => Promise<{ data: any[]; hasNext: boolean; nextCursor: string | null; portalCounts?: Record<string, number> }>
): void {
  (async () => {
    incMetric("refreshStarted");
    const { acquired, lockKey } = await trySingleFlightLock(cacheKey);
    if (!acquired) return;
    try {
      const result = await fetchFn();
      await setCachedJobs(cacheKey, {
        data: result.data,
        hasNext: result.hasNext,
        nextCursor: result.nextCursor,
        page: 0, // will be set by caller context if needed
        createdAt: Date.now(),
      });
      if (result.portalCounts) {
        await setCachedPortalCounts({ portalCounts: result.portalCounts, createdAt: Date.now() });
      }
      incMetric("refreshCompleted");
    } catch {
      incMetric("refreshFailed");
    } finally {
      await releaseSingleFlightLock(lockKey);
    }
  })();
}

function buildDefaultPortalCounts(): Record<string, number> {
  return { all: 0, linkedin: 0, indeed: 0, naukri: 0, internshala: 0, foundit: 0, wellfound: 0, glassdoor: 0, other: 0 };
}

// ─── Core DB query logic (extracted for reuse in cache + background refresh) ──
async function fetchPortalJobsFromDB(params: {
  portal: string;
  keyword: string;
  location: string;
  jobTypeParam: string;
  expParam: string;
  remoteParam: string;
  datePostedParam: string;
  skillsParam: string;
  page: number;
  limit: number;
  /** Opaque keyset cursor from a previous page (base64url of {t,i}). */
  cursor?: string | null;
  allowedSources?: string[] | null;
  tracker?: JobsDiagnosticsTracker;
  parsedIntent?: ParsedQueryIntent;
  /**
   * Pre-started counts lookup. When provided, the counts Redis GET reuses
   * this in-flight promise instead of issuing a second identical GET after
   * the entry lookup has already resolved.
   */
  countsPromise?: Promise<PortalCountsEntry | null>;
}): Promise<{
  data: any[];
  hasNext: boolean;
  nextCursor: string | null;
  totalJobs: number;
  totalPages: number;
  portalCounts?: Record<string, number>;
}> {
  const { portal, keyword, location, jobTypeParam, expParam, remoteParam, datePostedParam, skillsParam, page, limit, cursor: portalCursorParam, allowedSources, tracker, parsedIntent, countsPromise } = params;

  const DEDICATED_PORTALS = ["linkedin", "indeed", "internshala", "wellfound", "naukri", "foundit", "glassdoor"];
  const PORTAL_SOURCES = [...DEDICATED_PORTALS, "jooble", "adzuna", "himalayas", "ziprecruiter"];

  const otherSourceFilter: Prisma.JobWhereInput = {
    AND: [
      { source: { notIn: DEDICATED_PORTALS } },
      { source: { in: PORTAL_SOURCES } },
    ],
  };

  let portalCondition: Prisma.JobWhereInput = {};
  if (allowedSources) {
    const permittedPortals = allowedSources.filter((s) => PORTAL_SOURCES.includes(s));
    if (portal === "other") {
      portalCondition = otherSourceFilter;
    } else if (portal !== "all" && PORTAL_SOURCES.includes(portal) && (permittedPortals.length === 0 || permittedPortals.includes(portal))) {
      portalCondition = { source: portal };
    } else {
      portalCondition = { source: { in: permittedPortals.length > 0 ? permittedPortals : PORTAL_SOURCES } };
    }
  } else if (portal === "other") {
    portalCondition = otherSourceFilter;
  } else if (portal !== "all") {
    portalCondition = { source: portal };
  } else {
    portalCondition = { source: { in: PORTAL_SOURCES } };
  }

  const categoryCondition: Prisma.JobWhereInput = {
    source: portal === "other"
      ? { notIn: DEDICATED_PORTALS }
      : (portal !== "all" && PORTAL_SOURCES.includes(portal) ? portal : { in: PORTAL_SOURCES }),
  };

  const { getActiveJobWhereClause } = await import("@/lib/job-freshness");
  const baseWhere = getActiveJobWhereClause(portalCondition);

  const andConditions: Prisma.JobWhereInput[] = [baseWhere, categoryCondition];

  // Keyword Filter
  if (keyword.trim()) {
    const q = keyword.trim();
    const qVariants = new Set<string>([q]);
    const qLower = q.toLowerCase();
    if (qLower.includes("full stack")) {
      qVariants.add(q.replace(/full\s+stack/gi, "Fullstack"));
    } else if (qLower.includes("fullstack")) {
      qVariants.add(q.replace(/fullstack/gi, "Full Stack"));
    }
    if (qLower.includes("front end")) {
      qVariants.add(q.replace(/front\s+end/gi, "Frontend"));
    } else if (qLower.includes("frontend")) {
      qVariants.add(q.replace(/frontend/gi, "Front End"));
    }
    if (qLower.includes("back end")) {
      qVariants.add(q.replace(/back\s+end/gi, "Backend"));
    } else if (qLower.includes("backend")) {
      qVariants.add(q.replace(/backend/gi, "Back End"));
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

  // Location Filter
  if (location.trim() && location.trim().toLowerCase() !== "india") {
    const locTerms = expandLocationTerms(location.trim());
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

  // Job Type Filter
  if (jobTypeParam.trim()) {
    const types = jobTypeParam.split(",").map((t) => t.trim().toLowerCase());
    const mappedTypes = types.map((t) => (t === "full-time" ? "full_time" : t === "part-time" ? "part_time" : t));
    andConditions.push({
      OR: [
        { type: { in: mappedTypes as JobType[] } },
        { jobType: { in: types } }
      ],
    });
  }

  // Experience Level Filter
  if (expParam.trim()) {
    const levels = expParam.split(",").map((l) => l.trim().toLowerCase());
    andConditions.push({
      experienceLevel: { in: levels as ExperienceLevel[] },
    });
  }

  // Remote Toggle
  if (remoteParam === "true") {
    andConditions.push({
      OR: [
        { isRemote: true },
        { locationType: "remote" },
        { location: { contains: "remote", mode: "insensitive" } },
      ],
    });
  }

  // Date Posted Filter
  if (datePostedParam) {
    const d = new Date();
    if (datePostedParam === "24h") d.setHours(d.getHours() - 24);
    else if (datePostedParam === "3d") d.setDate(d.getDate() - 3);
    else if (datePostedParam === "7d") d.setDate(d.getDate() - 7);
    andConditions.push({ postedAtDate: { gte: d } });
  }

  // Skills filter
  if (skillsParam.trim()) {
    const skillList = skillsParam.split(",").map((s) => s.trim()).filter(Boolean);
    if (skillList.length > 0) {
      const skillVariations: string[] = [];
      for (const s of skillList) {
        skillVariations.push(s, s.toLowerCase(), s.toUpperCase());
        skillVariations.push(s.charAt(0).toUpperCase() + s.slice(1).toLowerCase());
      }
      const uniqueVariations = Array.from(new Set(skillVariations));
      andConditions.push({
        OR: [
          ...skillList.map((s) => ({ matchedSkill: { equals: s, mode: "insensitive" as const } })),
          { skills: { hasSome: uniqueVariations } },
          ...skillList.map((s) => ({ title: { contains: s, mode: "insensitive" as const } })),
        ],
      });
    }
  }

  const finalWhereClause: Prisma.JobWhereInput = { AND: andConditions };

  let fetchDurationMs = 0;
  let portalCountsDurationMs = 0;
  let portalCountsFromCache = false;

  // PERFORMANCE CONTRACT (db/api efficiency audit):
  //  - NO exact COUNT query for portal listings. The page fetch takes limit+1
  //    rows; the extra row only signals hasNext.
  //  - Cursor keyset continuation when the client passes ?cursor= (opaque,
  //    base64url of [postedAtMs, id]). Without a cursor we fall back to skip
  //    for the FIRST page only (skip=0 is free); deep pages via cursor avoid
  //    OFFSET work entirely.
  //  - Narrow select: exclude description/requirements — the portal DTO below
  //    never used them; they were pure egress waste.
  const fetchPromise = (async () => {
    const t0 = performance.now();
    // Decode keyset cursor when present. Malformed cursors fail closed to
    // first page — they must never throw or leak into the keyset WHERE.
    const portalCursor: PortalCursor | null = decodePortalCursor(portalCursorParam);

    const keysetWhere: Prisma.JobWhereInput = portalCursor
      ? (buildPortalKeysetWhere(portalCursor) as Prisma.JobWhereInput)
      : {};

    const jobs = await prisma.job.findMany({
      where: portalCursor
        ? { AND: [finalWhereClause, keysetWhere] }
        : finalWhereClause,
      select: PORTAL_JOB_DTO_SELECT,
      orderBy: [
        { postedAtDate: { sort: "desc", nulls: "last" } },
        { id: "desc" },
      ],
      // First page without cursor: skip=0 (no OFFSET cost). Continuation uses
      // the keyset WHERE above — never skip>0.
      skip: portalCursor ? 0 : Math.max(0, (page - 1) * limit),
      take: limit + 1,
    });
    fetchDurationMs = performance.now() - t0;
    return jobs;
  })();

  const portalCountsPromise = (async (): Promise<Record<string, number>> => {
    const t0 = performance.now();
    // Reuse the caller's pre-started lookup when available (one counts GET
    // per request across hit and miss paths); otherwise fetch counts now.
    const countsEntry = countsPromise ? await countsPromise : await getCachedPortalCounts();
    if (countsEntry) {
      portalCountsDurationMs = performance.now() - t0;
      portalCountsFromCache = true;
      return countsEntry.portalCounts;
    }

    // Compute counts only when not cached
    const baseWhereNoPortal = getActiveJobWhereClause({ source: { in: PORTAL_SOURCES } });
    const countsBySource = await prisma.job.groupBy({
      by: ['source'],
      where: { AND: [baseWhereNoPortal, { source: { in: PORTAL_SOURCES } }] },
      _count: { id: true },
    });

    const counts: Record<string, number> = buildDefaultPortalCounts();
    countsBySource.forEach((item) => {
      const src = (item.source || '').toLowerCase();
      if (src in counts && src !== 'other') {
        counts[src] = item._count.id;
      } else {
        counts.other += item._count.id;
      }
    });
    counts.all = Object.keys(counts).filter((k) => k !== 'all').reduce((sum, key) => sum + counts[key], 0);
    portalCountsDurationMs = performance.now() - t0;
    return counts;
  })();

  const tWall0 = performance.now();
  const [dbJobs, portalCounts] = await Promise.all([
    fetchPromise,
    portalCountsPromise,
  ]);
  const parallelDbWall = performance.now() - tWall0;

  if (tracker) {
    tracker.record("db_fetch_query", fetchDurationMs, true);
    if (portalCountsFromCache) {
      tracker.record("portal_counts_cache", portalCountsDurationMs);
    } else {
      tracker.record("portal_counts_query", portalCountsDurationMs, true);
    }
    tracker.record("parallel_db_wall", parallelDbWall);
  }

  const tDedup0 = performance.now();
  // Keyset hasNext detection happens BEFORE dedupe so the extra row is only
  // used for the flag; the response exposes ≤limit jobs.
  const { pageRows, hasNext } = derivePortalPage(dbJobs, limit);
  const { unique: dedupedJobs } = dedupeDbJobs(pageRows);
  if (tracker) tracker.record("js_deduplication", performance.now() - tDedup0);

  const tDto0 = performance.now();
  const formattedJobs = dedupedJobs.map((j) => ({
    id: j.id,
    sourceId: j.sourceId || j.id,
    source: j.source || "linkedin",
    sourceUrl: j.sourceUrl || j.applyUrl || "",
    applyUrl: j.applyUrl,
    title: j.title,
    company: j.company,
    logo: j.companyLogo || null,
    location: j.location,
    isRemote: j.isRemote,
    employmentType: j.type === "full_time" ? "full-time" : j.type === "part_time" ? "part-time" : (j.type as any),
    experience: j.experienceLevel as any,
    salary: j.salary,
    salaryMin: j.salaryMin || null,
    salaryMax: j.salaryMax || null,
    postedDate: j.postedAtDate ? j.postedAtDate.toISOString() : "",
    postedAtISO: j.postedAtDate ? j.postedAtDate.toISOString() : "",
    skills: j.skills,
  }));
  if (tracker) tracker.record("dto_transformation", performance.now() - tDto0);

  // Continuation cursor from the last job on this page (null when no next).
  // A dateless boundary row encodes the NULL-date tail cursor (n=true) so the
  // next page continues strictly after it instead of stopping early.
  const lastJob = dedupedJobs[dedupedJobs.length - 1];
  const nextCursor = buildPortalNextCursor(lastJob, hasNext);

  return {
    data: formattedJobs,
    hasNext,
    nextCursor,
    totalJobs: hasNext ? (page - 1) * limit + formattedJobs.length + 1 : (page - 1) * limit + formattedJobs.length,
    totalPages: hasNext ? page + 1 : page,
    portalCounts,
  };
}
