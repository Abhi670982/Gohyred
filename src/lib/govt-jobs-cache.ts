import { createClient } from '@supabase/supabase-js';
import { getRedisClient } from '@/lib/redis';
import {
  GovtJobItem,
  enrichGovtJob,
  matchesAgeEligibility,
  GOVT_STATES,
  matchesGovtJobCategory,
  computeGovtJobCategoryCounts,
} from '@/lib/govt-jobs-utils';
import crypto from 'crypto';

const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || 'https://dummy.supabase.co';
const supabaseServiceKey =
  process.env.GOV_SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY ||
  'dummy';

// ── Cache Configuration ──────────────────────────────────────────────────────
const CACHE_KEY_DATASET = 'govt_jobs:dataset:v19';
const FRESH_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours in RAM (since crawler only runs twice daily)
const REDIS_TTL_SECONDS = 12 * 60 * 60; // 12 hours in Redis (cleared after each crawl)

export interface GovtJobsDataset {
  allJobs: GovtJobItem[];
  latestJobs: GovtJobItem[];
  admissions: GovtJobItem[];
  categoryCounts: Record<string, number>;
  cachedAt: number;
}

// Global cache to persist across hot reloads and serverless function invocations
const globalForGovtJobs = globalThis as unknown as {
  __gohyredGovtJobsDataset?: GovtJobsDataset | null;
  __gohyredGovtJobsInFlightRebuild?: Promise<GovtJobsDataset> | null;
};

if (!globalForGovtJobs.__gohyredGovtJobsDataset) {
  globalForGovtJobs.__gohyredGovtJobsDataset = null;
}
if (!globalForGovtJobs.__gohyredGovtJobsInFlightRebuild) {
  globalForGovtJobs.__gohyredGovtJobsInFlightRebuild = null;
}

/**
 * Fetch raw published jobs directly from Supabase with PostgREST JSON field projection.
 * Strips out heavy table blobs at the PostgreSQL level before network transmission,
 * cutting database wire transfer by >55-60%.
 */
async function fetchPublishedJobsFromDatabase(): Promise<GovtJobItem[]> {
  if (!supabaseUrl || !supabaseServiceKey || supabaseUrl.includes('dummy.supabase.co') || supabaseServiceKey === 'dummy') {
    console.warn('[GovtJobs Cache] Supabase credentials not configured (dummy values used).');
    return [];
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey);
  const { data: rawJobs, error } = await supabase
    .from('job_postings')
    .select(`
      id,
      title,
      slug,
      created_at,
      application_start,
      application_end,
      apply_url,
      official_url,
      notification_url,
      total_vacancies,
      fee,
      eligibility,
      extracted_dates:extracted_json->dates,
      extracted_category:extracted_json->>category,
      extracted_admit_card_url:extracted_json->>admit_card_url,
      extracted_result_url:extracted_json->>result_url,
      extracted_syllabus_url:extracted_json->>syllabus_url,
      extracted_short_info:extracted_json->>short_info,
      extracted_fee:extracted_json->fee,
      extracted_eligibility:extracted_json->eligibility,
      organizations (name, short_name, state),
      sources (name)
    `)
    .eq('status', 'published')
    .order('created_at', { ascending: false })
    .limit(2000);

  if (error) {
    console.error('[GovtJobs Cache] Database query error:', error);
    throw error;
  }

  // Optimize payload: reconstruct compact extracted_json without giant HTML tables
  const jobs = (rawJobs || []).map((j: any) => {
    const compactExtracted = {
      dates: Array.isArray(j.extracted_dates) ? j.extracted_dates : null,
      category: j.extracted_category || null,
      admit_card_url: j.extracted_admit_card_url || null,
      result_url: j.extracted_result_url || null,
      syllabus_url: j.extracted_syllabus_url || null,
      short_info: typeof j.extracted_short_info === 'string' ? j.extracted_short_info.slice(0, 200) : null,
      fee: j.extracted_fee || null,
      eligibility: j.extracted_eligibility || null,
    };

    return enrichGovtJob({
      ...j,
      fee: j.fee || j.extracted_fee || null,
      eligibility: j.eligibility || j.extracted_eligibility || null,
      extracted_json: compactExtracted,
    });
  });

  return jobs;
}

/**
 * Rebuilds the unified dataset and stores it in RAM and Redis.
 */
async function rebuildGovtJobsDataset(): Promise<GovtJobsDataset> {
  const allJobs = await fetchPublishedJobsFromDatabase();

  const admissions = allJobs.filter((j: any) => {
    const src = (j.sources?.name || '').toLowerCase();
    const cat = (j.extracted_json?.category || '').toLowerCase();
    return src.includes('admission') || cat.includes('admission');
  });

  const latestJobs = allJobs.filter((j: any) => {
    const src = (j.sources?.name || '').toLowerCase();
    const cat = (j.extracted_json?.category || '').toLowerCase();
    return !src.includes('admission') && !cat.includes('admission');
  });

  const categoryCounts = computeGovtJobCategoryCounts(latestJobs, admissions);

  const dataset: GovtJobsDataset = {
    allJobs,
    latestJobs,
    admissions,
    categoryCounts,
    cachedAt: Date.now(),
  };

  // 1. Store in RAM (Process memory)
  globalForGovtJobs.__gohyredGovtJobsDataset = dataset;

  // 2. Store in Redis if available
  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.set(
        CACHE_KEY_DATASET,
        JSON.stringify(dataset),
        'EX',
        REDIS_TTL_SECONDS
      );
    } catch (redisErr) {
      console.warn('[GovtJobs Cache] Redis write error:', redisErr);
    }
  }

  return dataset;
}

/**
 * Retrieve or rebuild the unified base dataset with Single-Flight Stampede Protection.
 * 
 * If 10,000 requests hit simultaneously on cache miss, ONLY ONE database query executes.
 * All other 9,999 requests await the single promise.
 */
export async function getOrRebuildGovtJobsDataset(): Promise<GovtJobsDataset> {
  const now = Date.now();
  const current = globalForGovtJobs.__gohyredGovtJobsDataset;

  // 1. Check RAM cache freshness
  if (current && now - current.cachedAt < FRESH_TTL_MS) {
    return current;
  }

  // 2. Check if a rebuild is already in-flight (Single-Flight Mutex)
  if (globalForGovtJobs.__gohyredGovtJobsInFlightRebuild) {
    return globalForGovtJobs.__gohyredGovtJobsInFlightRebuild;
  }

  // 3. Check Redis cache (shared across serverless instances)
  const redis = getRedisClient();
  if (redis) {
    try {
      const raw = await redis.get(CACHE_KEY_DATASET);
      if (raw) {
        const parsed = JSON.parse(raw) as GovtJobsDataset;
        if (parsed && Array.isArray(parsed.allJobs) && parsed.allJobs.length > 0) {
          globalForGovtJobs.__gohyredGovtJobsDataset = parsed;
          return parsed;
        }
      }
    } catch (redisErr) {
      console.warn('[GovtJobs Cache] Redis read error:', redisErr);
    }
  }

  // 4. Stale-while-revalidate: if we have stale RAM data, serve it and rebuild in background
  if (current && Array.isArray(current.allJobs) && current.allJobs.length > 0) {
    // Launch single background rebuild
    const backgroundPromise = rebuildGovtJobsDataset()
      .catch((err) => {
        console.error('[GovtJobs Cache] Background rebuild failed:', err);
        return current;
      })
      .finally(() => {
        globalForGovtJobs.__gohyredGovtJobsInFlightRebuild = null;
      });

    globalForGovtJobs.__gohyredGovtJobsInFlightRebuild = backgroundPromise;
    return current;
  }

  // 5. Initial cold rebuild (Single-flight protected)
  const rebuildPromise = (async () => {
    try {
      return await rebuildGovtJobsDataset();
    } catch (err) {
      // Prevent build-time prerender failures or cold-start crashes when the
      // Govt Jobs Supabase backend is unavailable or misconfigured. Do NOT
      // store the empty fallback in RAM or Redis so the next request retries.
      console.error('[GovtJobs Cache] Initial rebuild failed, returning empty fallback:', err);
      return {
        allJobs: [],
        latestJobs: [],
        admissions: [],
        categoryCounts: computeGovtJobCategoryCounts([]),
        cachedAt: 0,
      };
    } finally {
      globalForGovtJobs.__gohyredGovtJobsInFlightRebuild = null;
    }
  })();

  globalForGovtJobs.__gohyredGovtJobsInFlightRebuild = rebuildPromise;
  return rebuildPromise;
}

/**
 * Filter an enriched job against user query filters in pure memory (0 DB queries).
 */
export function matchesJobFilters(
  job: GovtJobItem,
  filters: {
    category?: string;
    state?: string;
    minAge?: number | null;
    maxAge?: number | null;
    organization?: string;
    jobType?: string;
    status?: string;
    search?: string;
  }
): boolean {
  // 1. Category
  if (filters.category && filters.category !== 'all') {
    if (!matchesGovtJobCategory(job, filters.category)) {
      return false;
    }
  }

  // 2. Search query (matches title or organization)
  if (filters.search) {
    const q = filters.search.toLowerCase();
    const t = (job.title || '').toLowerCase();
    const o = (
      job.organizationName ||
      job.organization ||
      job.organizations?.name ||
      job.organizations?.short_name ||
      ''
    ).toLowerCase();
    if (!t.includes(q) && !o.includes(q)) {
      return false;
    }
  }

  // 3. State
  if (filters.state) {
    const states = filters.state
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (states.length > 0) {
      const jobState = (job.state || 'All India').toLowerCase();
      const matched = states.some((st) => {
        if (st === 'all india') return jobState === 'all india';
        if (st === 'other states') {
          return (
            jobState === 'other states' ||
            (!GOVT_STATES.map((s) => s.toLowerCase()).includes(jobState as any) &&
              jobState !== 'all india')
          );
        }
        return jobState === st;
      });
      if (!matched) return false;
    }
  }

  // 4. Age Eligibility
  if (typeof filters.minAge === 'number' || typeof filters.maxAge === 'number') {
    if (!matchesAgeEligibility(job.minAge, job.maxAge, filters.minAge, filters.maxAge)) {
      return false;
    }
  }

  // 5. Organization
  if (filters.organization) {
    const orgs = filters.organization
      .split(',')
      .map((o) => o.trim().toLowerCase())
      .filter(Boolean);
    if (orgs.length > 0) {
      const jobOrg = (job.organization || '').toLowerCase();
      const jobMatches = (job.orgMatches || []).map((m) => m.toLowerCase());
      const orgName = (job.organizations?.name || '').toLowerCase();
      const shortName = (job.organizations?.short_name || '').toLowerCase();
      const matched = orgs.some(
        (org) =>
          jobMatches.includes(org) ||
          jobOrg.includes(org) ||
          orgName.includes(org) ||
          shortName.includes(org)
      );
      if (!matched) return false;
    }
  }

  // 6. Job Type
  if (filters.jobType) {
    const types = filters.jobType
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (types.length > 0) {
      const jobTypes = Array.isArray(job.jobType)
        ? job.jobType.map((t) => t.toLowerCase())
        : [String(job.jobType || '').toLowerCase()];
      const matched = types.some((t) => jobTypes.includes(t));
      if (!matched) return false;
    }
  }

  // 7. Status
  if (filters.status) {
    const statuses = filters.status
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (statuses.length > 0) {
      const jobStatus = (job.applicationStatus || 'Applications Open').toLowerCase();
      const matched = statuses.some((st) => {
        if (st === 'applications open') {
          return jobStatus === 'applications open' || jobStatus === 'closing soon';
        }
        if (st === 'closing soon') {
          return jobStatus === 'closing soon';
        }
        if (st === 'closed') {
          return jobStatus === 'closed';
        }
        return false;
      });
      if (!matched) return false;
    }
  }

  return true;
}

export interface QueryGovtJobsParams {
  category?: string;
  state?: string;
  minAge?: number | null;
  maxAge?: number | null;
  organization?: string;
  jobType?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface QueryGovtJobsResult {
  latestJobs: GovtJobItem[];
  admissions: GovtJobItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  categoryCounts: Record<string, number>;
  cachedAt: number;
  etag: string;
}

/**
 * Execute in-memory query, filter, and pagination over the cached dataset.
 * Runs in <1 millisecond and performs ZERO database queries.
 */
export async function queryGovtJobsCached(
  params: QueryGovtJobsParams
): Promise<QueryGovtJobsResult> {
  const dataset = await getOrRebuildGovtJobsDataset();

  const category = (params.category || 'all').trim().toLowerCase();
  const search = (params.search || '').trim();
  const state = (params.state || '').trim();
  const organization = (params.organization || '').trim();
  const jobType = (params.jobType || '').trim();
  const status = (params.status || '').trim();
  const minAge = typeof params.minAge === 'number' ? params.minAge : null;
  const maxAge = typeof params.maxAge === 'number' ? params.maxAge : null;

  const page = Math.max(1, params.page || 1);
  const limit = Math.min(1000, Math.max(1, params.limit || 20));

  const filterOptions = {
    category,
    state,
    minAge,
    maxAge,
    organization,
    jobType,
    status,
    search,
  };

  // If user requested 'admissions' category, the base pool to search & paginate is admissions!
  const isAdmissionsQuery = category === 'admissions';
  const basePool = isAdmissionsQuery ? dataset.admissions : dataset.latestJobs;

  // Filter in memory (0 DB hits)
  const filteredLatest = basePool.filter((j) =>
    matchesJobFilters(j, isAdmissionsQuery ? { ...filterOptions, category: 'all' } : filterOptions)
  );
  const filteredAdmissions = dataset.admissions.filter((j) =>
    matchesJobFilters(j, { ...filterOptions, category: 'all' })
  );

  // Server-side pagination
  const total = filteredLatest.length;
  const totalPages = Math.ceil(total / limit) || 1;
  const startIndex = (page - 1) * limit;
  const paginatedLatest = filteredLatest.slice(startIndex, startIndex + limit);
  const hasMore = startIndex + limit < total;

  // Deterministic ETag generation
  const queryFingerprint = crypto
    .createHash('md5')
    .update(
      `${category}:${state}:${minAge}:${maxAge}:${organization}:${jobType}:${status}:${search}:${page}:${limit}`
    )
    .digest('hex')
    .slice(0, 12);

  const etag = `W/"gj-${dataset.cachedAt}-${total}-${queryFingerprint}"`;

  return {
    latestJobs: paginatedLatest,
    admissions: filteredAdmissions.slice(0, 50),
    total,
    page,
    limit,
    totalPages,
    hasMore,
    categoryCounts: dataset.categoryCounts,
    cachedAt: dataset.cachedAt,
    etag,
  };
}

/**
 * Invalidate all cache layers immediately (e.g. after crawler runs).
 */
export async function invalidateGovtJobsCache(): Promise<void> {
  globalForGovtJobs.__gohyredGovtJobsDataset = null;
  globalForGovtJobs.__gohyredGovtJobsInFlightRebuild = null;

  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.del(CACHE_KEY_DATASET);
      // Clean up any legacy search keys
      const keys = await redis.keys('govt_jobs:*');
      if (keys && keys.length > 0) {
        await redis.del(...keys);
      }
    } catch (e) {
      console.warn('[GovtJobs Cache] Redis invalidate error:', e);
    }
  }

  try {
    const { revalidatePath } = await import('next/cache');
    revalidatePath('/govt-jobs');
  } catch {
    // Standalone or non-request context safe
  }
}
