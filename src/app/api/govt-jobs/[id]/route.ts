import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getOrSetCache } from '@/lib/server-cache';
import { enrichGovtJob } from '@/lib/govt-jobs-utils';

export const dynamic = 'force-dynamic';

const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || 'https://dummy.supabase.co';
const supabaseServiceKey =
  process.env.GOV_SUPABASE_SERVICE_ROLE_KEY ||
  process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY ||
  'dummy';

type Props = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, { params }: Props) {
  try {
    const { id } = await params;
    if (!id) {
      return NextResponse.json(
        { success: false, error: 'Job ID is required' },
        { status: 400 }
      );
    }

    const cacheKey = `govt_job:api:v8:${id}`;

    // Single-Flight Stampede protected fetcher (24h cache in RAM + Redis)
    const result = await getOrSetCache(cacheKey, 86400, async () => {
      const supabase = createClient(supabaseUrl, supabaseServiceKey);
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
        return null;
      }

      return enrichGovtJob(data);
    });

    if (!result) {
      return NextResponse.json(
        { success: false, error: 'Job not found' },
        { status: 404 }
      );
    }

    const etag = `W/"gj-item-${id}-${result.created_at || 'v1'}"`;
    const cacheControl = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';

    const ifNoneMatch = request.headers.get('if-none-match');
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          'ETag': etag,
          'Cache-Control': cacheControl,
        },
      });
    }

    return NextResponse.json(
      { success: true, data: result },
      {
        headers: {
          'ETag': etag,
          'Cache-Control': cacheControl,
        },
      }
    );
  } catch (error: any) {
    console.error('Govt Job Single API Error:', error);
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
