/**
 * POST /api/share-job
 *
 * Accepts { jobId: string } and returns { slug: string, shortUrl: string }.
 * Creates a SharedJobLink row if one doesn't already exist for the job.
 *
 * This endpoint is public (no auth required) — anyone sharing a job card
 * (logged-in or not) can create/retrieve a short URL.
 *
 * Rate-limiting is handled at the edge/CDN layer (Vercel or Cloudflare).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getOrCreateSlug } from '@/lib/shared-job';

export const runtime = 'nodejs'; // needs Prisma

// Simple UUID-v4 shape validation — prevents DB lookup on obviously invalid input
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);

    if (!body || typeof body.jobId !== 'string' || !body.jobId.trim()) {
      return NextResponse.json(
        { success: false, error: 'jobId is required' },
        { status: 400 },
      );
    }

    const jobId = body.jobId.trim();

    if (!UUID_RE.test(jobId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid jobId format' },
        { status: 400 },
      );
    }

    // Verify the job exists and is active — don't create short links for ghosts
    const job = await prisma.job.findUnique({
      where: { id: jobId },
      select: { id: true, isActive: true },
    });

    if (!job || !job.isActive) {
      return NextResponse.json(
        { success: false, error: 'Job not found or no longer active' },
        { status: 404 },
      );
    }

    const slug = await getOrCreateSlug(jobId);

    // Build the canonical short URL. In production `x-forwarded-host` gives the
    // real hostname; fall back to the Host header for local dev.
    const host =
      req.headers.get('x-forwarded-host') ||
      req.headers.get('host') ||
      'gohyred.com';
    const proto = host.startsWith('localhost') ? 'http' : 'https';
    const shortUrl = `${proto}://${host}/j/${slug}`;

    return NextResponse.json(
      { success: true, slug, shortUrl },
      {
        status: 200,
        headers: {
          // Cache at the CDN edge for 1 hour — slug→jobId mapping is immutable
          'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
        },
      },
    );
  } catch (err) {
    console.error('[/api/share-job] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 },
    );
  }
}
