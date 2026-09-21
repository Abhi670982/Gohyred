import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getRedisClient } from '@/lib/redis';

const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || '';
const supabaseServiceKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseServiceKey);

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') || '';
    
    // Construct Redis Cache Key
    const cacheKey = `govt_jobs:public:search:${search.toLowerCase()}`;
    const redis = getRedisClient();

    if (redis) {
      const cached = await redis.get(cacheKey);
      if (cached) {
        return NextResponse.json({ success: true, data: JSON.parse(cached), cached: true });
      }
    }

    // Determine IDs for sources if we need to split them, but we can just fetch all published jobs
    // and let the frontend split them based on the source_id/name.
    // We join with sources to get the source name (Latest Jobs vs Admission).
    let query = supabase
      .from('job_postings')
      .select(`
        id, 
        title, 
        created_at, 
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

    const resultData = {
      latestJobs: jobs.filter((j: any) => j.sources?.name === 'Sarkari Result Latest Jobs'),
      admissions: jobs.filter((j: any) => j.sources?.name === 'Sarkari Result Admission')
    };

    // Store in Redis for 1 hour
    if (redis) {
      await redis.set(cacheKey, JSON.stringify(resultData), "EX", 3600);
    }

    return NextResponse.json({ success: true, data: resultData, cached: false });
  } catch (error: any) {
    console.error('Govt Jobs API Error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
