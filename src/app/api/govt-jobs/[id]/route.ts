import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getRedisClient } from '@/lib/redis';
import {
  enrichGovtJob
} from '@/lib/govt-jobs-utils';

const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || '';
const supabaseServiceKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseServiceKey);

type Props = {
  params: Promise<{ id: string }>;
};

export async function GET(request: Request, { params }: Props) {
  try {
    const { id } = await params;
    if (!id) {
      return NextResponse.json({ success: false, error: 'Job ID is required' }, { status: 400 });
    }

    const redis = getRedisClient();
    const cacheKey = `govt_job:api:v5:${id}`;

    if (redis) {
      try {
        const cached = await redis.get(cacheKey);
        if (cached) {
          return NextResponse.json({ success: true, data: JSON.parse(cached), cached: true });
        }
      } catch (err) {
        console.warn('Redis read failed for single job API:', err);
      }
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    const query = supabase
      .from('job_postings')
      .select(`
        *,
        organizations (name, short_name, state),
        sources (name)
      `);

    const { data, error } = isUuid
      ? await query.eq('id', id).maybeSingle()
      : await query.eq('slug', id).maybeSingle();

    if (error || !data) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    const result = enrichGovtJob(data);

    if (redis) {
      try {
        await redis.set(cacheKey, JSON.stringify(result), 'EX', 86400);
      } catch (err) {
        console.warn('Redis write failed for single job API:', err);
      }
    }

    return NextResponse.json({ success: true, data: result });
  } catch (error: any) {
    console.error('Govt Job Single API Error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
