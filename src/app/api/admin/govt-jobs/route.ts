import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { verifyAdmin } from '@/lib/admin-auth';
import { invalidateGovtJobsCache } from '@/lib/govt-jobs-cache';

// We must use the Service Role Key here to bypass RLS and perform admin actions
const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || 'https://dummy.supabase.co';
const supabaseServiceKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY || 'dummy';

const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

export async function GET(request: Request) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') || '';
    const status = searchParams.get('status') || 'all';
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = parseInt(searchParams.get('limit') || '40', 10);
    const offset = (page - 1) * limit;

    let query = supabaseAdmin
      .from('job_postings')
      .select('*, organizations(name, short_name), sources(name)', { count: 'exact' });

    if (search) {
      query = query.ilike('title', `%${search}%`);
    }

    if (status !== 'all') {
      query = query.eq('status', status);
    }

    const { data: jobs, error, count } = await query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw error;

    return NextResponse.json({ success: true, data: jobs, total: count });
  } catch (error: any) {
    console.error('Admin Govt Jobs GET error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { id, updates } = await request.json();

    if (!id || !updates) {
      return NextResponse.json({ success: false, error: 'Missing id or updates' }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from('job_postings')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    await invalidateGovtJobsCache();

    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    console.error('Admin Govt Jobs PATCH error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ success: false, error: 'Missing job id' }, { status: 400 });
    }

    const { error } = await supabaseAdmin
      .from('job_postings')
      .delete()
      .eq('id', id);

    if (error) throw error;

    await invalidateGovtJobsCache();

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Admin Govt Jobs DELETE error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
