import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getRedisClient } from '@/lib/redis';
import { 
  GovtJobItem,
  enrichGovtJob,
  matchesAgeEligibility,
  GOVT_STATES
} from '@/lib/govt-jobs-utils';

const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || '';
const supabaseServiceKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseServiceKey);

// In-memory fallback cache (prevents database hits when Redis is not configured or offline)
const MEMORY_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const serverMemoryCache = new Map<string, { timestamp: number; data: any }>();

function getFromMemory(key: string) {
  const item = serverMemoryCache.get(key);
  if (!item) return null;
  if (Date.now() - item.timestamp > MEMORY_CACHE_TTL_MS) {
    serverMemoryCache.delete(key);
    return null;
  }
  return item.data;
}

function setToMemory(key: string, data: any) {
  serverMemoryCache.set(key, { timestamp: Date.now(), data });
}

function matchesCategoryFilter(title: string, category: string): boolean {
  if (!category || category === 'all') return true;
  const t = (title || '').toLowerCase();
  if (category === 'upsc') {
    return /\bupsc\b/i.test(t) || t.includes('union public service');
  }
  if (category === 'ssc') {
    return /\bssc\b/i.test(t) || t.includes('staff selection');
  }
  if (category === 'rrb') {
    return /\b(rrb|railway|railways|rrc)\b/i.test(t) || t.includes('railway recruitment');
  }
  return true;
}

/**
 * Deterministic, normalized Redis cache key generator.
 * Produces identical keys regardless of filter param order or casing.
 */
function generateDeterministicCacheKey(params: {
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
}): string {
  const parts: string[] = [];

  // Normalized Category
  const cat = (params.category || 'all').trim().toLowerCase();
  parts.push(`cat:${cat}`);

  // Normalized State (sorted for multi-values)
  if (params.state) {
    const states = params.state
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean)
      .sort()
      .join(',');
    if (states) parts.push(`st:${states}`);
  }

  // Normalized Age
  if (typeof params.minAge === 'number' && !isNaN(params.minAge)) {
    parts.push(`min:${params.minAge}`);
  }
  if (typeof params.maxAge === 'number' && !isNaN(params.maxAge)) {
    parts.push(`max:${params.maxAge}`);
  }

  // Normalized Organization (sorted)
  if (params.organization) {
    const orgs = params.organization
      .split(',')
      .map(o => o.trim().toLowerCase())
      .filter(Boolean)
      .sort()
      .join(',');
    if (orgs) parts.push(`org:${orgs}`);
  }

  // Normalized Job Type (sorted)
  if (params.jobType) {
    const jts = params.jobType
      .split(',')
      .map(t => t.trim().toLowerCase())
      .filter(Boolean)
      .sort()
      .join(',');
    if (jts) parts.push(`jt:${jts}`);
  }

  // Normalized Status (sorted)
  if (params.status) {
    const stats = params.status
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean)
      .sort()
      .join(',');
    if (stats) parts.push(`stat:${stats}`);
  }

  // Normalized Search
  if (params.search) {
    const q = params.search.trim().toLowerCase();
    if (q) parts.push(`q:${q}`);
  }

  // Pagination
  const page = params.page && params.page > 0 ? params.page : 1;
  const limit = params.limit && params.limit > 0 ? Math.min(params.limit, 100) : 20;
  parts.push(`p:${page}`);
  parts.push(`l:${limit}`);

  return `govt_jobs:v17:${parts.join(':')}`;
}

/**
 * Checks if an enriched job matches all provided optional filter conditions.
 * No filter is mandatory — missing filters are skipped.
 */
function matchesJobFilters(job: GovtJobItem, filters: {
  category?: string;
  state?: string;
  minAge?: number | null;
  maxAge?: number | null;
  organization?: string;
  jobType?: string;
  status?: string;
  search?: string;
}): boolean {
  // 1. Category (optional)
  if (filters.category && filters.category !== 'all') {
    if (!matchesCategoryFilter(job.title, filters.category)) {
      return false;
    }
  }

  // 2. Search query (optional)
  if (filters.search) {
    const q = filters.search.toLowerCase();
    const t = (job.title || '').toLowerCase();
    const o = (job.organizationName || job.organization || job.organizations?.name || '').toLowerCase();
    if (!t.includes(q) && !o.includes(q)) {
      return false;
    }
  }

  // 3. State (optional, can be comma-separated)
  if (filters.state) {
    const states = filters.state.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    if (states.length > 0) {
      const jobState = (job.state || 'All India').toLowerCase();
      const matched = states.some(st => {
        if (st === 'all india') return jobState === 'all india';
        if (st === 'other states') {
          return jobState === 'other states' || (!GOVT_STATES.map(s => s.toLowerCase()).includes(jobState as any) && jobState !== 'all india');
        }
        return jobState === st;
      });
      if (!matched) return false;
    }
  }

  // 4. Age Eligibility (optional)
  if (typeof filters.minAge === 'number' || typeof filters.maxAge === 'number') {
    if (!matchesAgeEligibility(job.minAge, job.maxAge, filters.minAge, filters.maxAge)) {
      return false;
    }
  }

  // 5. Organization (optional, can be comma-separated)
  if (filters.organization) {
    const orgs = filters.organization.split(',').map(o => o.trim().toLowerCase()).filter(Boolean);
    if (orgs.length > 0) {
      const jobOrg = (job.organization || '').toLowerCase();
      const jobMatches = (job.orgMatches || []).map(m => m.toLowerCase());
      const matched = orgs.some(org => jobMatches.includes(org) || jobOrg.includes(org));
      if (!matched) return false;
    }
  }

  // 6. Job Type (optional, can be comma-separated)
  if (filters.jobType) {
    const types = filters.jobType.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
    if (types.length > 0) {
      const jobTypes = Array.isArray(job.jobType) 
        ? job.jobType.map(t => t.toLowerCase())
        : [String(job.jobType || '').toLowerCase()];
      const matched = types.some(t => jobTypes.includes(t));
      if (!matched) return false;
    }
  }

  // 7. Status (optional)
  if (filters.status) {
    const statuses = filters.status.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    if (statuses.length > 0) {
      const jobStatus = (job.applicationStatus || 'Applications Open').toLowerCase();
      const matched = statuses.some(st => {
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

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const category = (searchParams.get('category') || 'all').trim().toLowerCase();
    const search = (searchParams.get('search') || searchParams.get('q') || '').trim();
    const state = (searchParams.get('state') || '').trim();
    const organization = (searchParams.get('organization') || searchParams.get('org') || '').trim();
    const jobType = (searchParams.get('jobType') || '').trim();
    const status = (searchParams.get('status') || '').trim();

    const minAgeRaw = searchParams.get('minAge');
    const maxAgeRaw = searchParams.get('maxAge');
    const minAge = minAgeRaw ? parseInt(minAgeRaw, 10) : null;
    const maxAge = maxAgeRaw ? parseInt(maxAgeRaw, 10) : null;

    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') || '100', 10) || 100));

    // Construct deterministic cache key
    const cacheKey = generateDeterministicCacheKey({
      category,
      state,
      minAge,
      maxAge,
      organization,
      jobType,
      status,
      search,
      page,
      limit,
    });

    const redis = getRedisClient();

    // 1. Cache Check: Redis
    if (redis) {
      try {
        const cached = await redis.get(cacheKey);
        if (cached) {
          return NextResponse.json({ 
            success: true, 
            data: JSON.parse(cached), 
            cached: true, 
            source: 'redis' 
          });
        }
      } catch (redisErr) {
        console.warn('[GovtJobs API] Redis read error, falling back to memory/DB:', redisErr);
      }
    }

    // 2. Cache Check: In-Memory
    const memCached = getFromMemory(cacheKey);
    if (memCached) {
      return NextResponse.json({ 
        success: true, 
        data: memCached, 
        cached: true, 
        source: 'memory' 
      });
    }

    // 3. Database Query (Cache Miss)
    let query = supabase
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
        extracted_json,
        organizations (name, short_name, state),
        sources (name)
      `)
      .eq('status', 'published')
      .order('created_at', { ascending: false })
      .limit(2000); // Fetch top matching candidates

    if (search) {
      query = query.ilike('title', `%${search}%`);
    }

    const { data: jobs, error } = await query;

    if (error) {
      throw error;
    }

    // Fully enrich raw jobs with all 9 fields
    const enrichedJobs = (jobs || []).map(enrichGovtJob);

    // Apply combined optional filters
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

    const filteredJobs = enrichedJobs.filter(j => matchesJobFilters(j, filterOptions));

    // Separate into latestJobs and admissions
    const allAdmissions = filteredJobs.filter((j: any) => j.sources?.name?.toLowerCase().includes('admission'));
    const allLatest = filteredJobs.filter((j: any) => !j.sources?.name?.toLowerCase().includes('admission'));

    // Server-side pagination
    const total = allLatest.length;
    const totalPages = Math.ceil(total / limit) || 1;
    const startIndex = (page - 1) * limit;
    const paginatedLatest = allLatest.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < total;

    const resultData = {
      latestJobs: paginatedLatest,
      admissions: allAdmissions.slice(0, 50),
      total,
      page,
      limit,
      totalPages,
      hasMore,
      categoryCounts: {
        all: allLatest.length,
        upsc: allLatest.filter((j: any) => matchesCategoryFilter(j.title, 'upsc')).length,
        ssc: allLatest.filter((j: any) => matchesCategoryFilter(j.title, 'ssc')).length,
        rrb: allLatest.filter((j: any) => matchesCategoryFilter(j.title, 'rrb')).length,
      }
    };

    // Store in Server In-Memory Cache (30 min)
    setToMemory(cacheKey, resultData);

    // Store in Redis Cache (1 hour = 3600s)
    if (redis) {
      try {
        await redis.set(cacheKey, JSON.stringify(resultData), "EX", 3600);
      } catch (redisErr) {
        console.warn('[GovtJobs API] Redis write failed:', redisErr);
      }
    }

    return NextResponse.json({ 
      success: true, 
      data: resultData, 
      cached: false, 
      source: 'supabase' 
    });
  } catch (error: any) {
    console.error('[GovtJobs API] Error:', error);
    return NextResponse.json({ 
      success: false, 
      error: error.message || 'Internal server error' 
    }, { status: 500 });
  }
}
