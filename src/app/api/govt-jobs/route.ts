import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getRedisClient } from '@/lib/redis';
import { extractGovtJobDates, isGovtJobExpired } from '@/lib/govt-jobs-utils';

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
  const t = title.toLowerCase();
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

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const search = (searchParams.get('search') || '').trim();
    const category = (searchParams.get('category') || 'all').trim().toLowerCase();
    
    // Construct Cache Key (v4 with extended date priority)
    const cacheKey = `govt_jobs:public:v4:cat:${category}:search:${search.toLowerCase()}`;
    const redis = getRedisClient();

    // 1. Try Redis Cache
    if (redis) {
      try {
        const cached = await redis.get(cacheKey);
        if (cached) {
          return NextResponse.json({ success: true, data: JSON.parse(cached), cached: true, source: 'redis' });
        }
      } catch (redisErr) {
        console.warn('Redis read failed, falling back to memory cache', redisErr);
      }
    }

    // 2. Try Server In-Memory Cache (0 database hits even without Redis)
    const memCached = getFromMemory(cacheKey);
    if (memCached) {
      return NextResponse.json({ success: true, data: memCached, cached: true, source: 'memory' });
    }

    // 3. Query Supabase (only if cache missed)
    let query = supabase
      .from('job_postings')
      .select(`
        id, 
        title, 
        created_at, 
        application_start,
        application_end,
        extracted_json,
        organizations (name, short_name, state),
        sources (name)
      `)
      .eq('status', 'published')
      .order('created_at', { ascending: false })
      .limit(200); // Fetch top 200 matching jobs

    if (search) {
      // Search in job title
      query = query.ilike('title', `%${search}%`);
    }

    const { data: jobs, error } = await query;

    if (error) {
      throw error;
    }

    const mapJob = (j: any) => {
      const dates = extractGovtJobDates(j);
      return {
        id: j.id,
        title: j.title,
        created_at: j.created_at,
        startDate: dates.startDate,
        lastDate: dates.lastDate,
        isExtended: dates.isExtended,
        organizations: j.organizations,
        sources: j.sources,
      };
    };

    const allLatest = (jobs || [])
      .filter((j: any) => j.sources?.name === 'Sarkari Result Latest Jobs' && !isGovtJobExpired(j))
      .map(mapJob);
    const allAdmissions = (jobs || [])
      .filter((j: any) => j.sources?.name === 'Sarkari Result Admission' && !isGovtJobExpired(j))
      .map(mapJob);

    // Apply category filter if specified
    const filteredLatest = category === 'all' 
      ? allLatest 
      : allLatest.filter((j: any) => matchesCategoryFilter(j.title, category));

    const filteredAdmissions = category === 'all' 
      ? allAdmissions 
      : allAdmissions.filter((j: any) => matchesCategoryFilter(j.title, category));

    const resultData = {
      latestJobs: filteredLatest,
      admissions: filteredAdmissions,
      totalLatestCount: allLatest.length,
      categoryCounts: {
        all: allLatest.length,
        upsc: allLatest.filter((j: any) => matchesCategoryFilter(j.title, 'upsc')).length,
        ssc: allLatest.filter((j: any) => matchesCategoryFilter(j.title, 'ssc')).length,
        rrb: allLatest.filter((j: any) => matchesCategoryFilter(j.title, 'rrb')).length,
      }
    };

    // Store in In-Memory Cache
    setToMemory(cacheKey, resultData);

    // Store in Redis Cache for 24 hours
    if (redis) {
      try {
        await redis.set(cacheKey, JSON.stringify(resultData), "EX", 86400);
      } catch (redisErr) {
        console.warn('Redis write failed', redisErr);
      }
    }

    return NextResponse.json({ success: true, data: resultData, cached: false, source: 'supabase' });
  } catch (error: any) {
    console.error('Govt Jobs API Error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

