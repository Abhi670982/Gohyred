import { NextRequest, NextResponse } from 'next/server';
import { verifyAdmin } from '@/lib/admin-auth';
import { verifyCronAuth } from '@/lib/cron-auth';
import { runGovtJobsCrawler } from '@/lib/govt-jobs-crawler';

export const dynamic = 'force-dynamic';
export const maxDuration = 300; // Allow sufficient time for crawl if executed in serverless

/**
 * Government Jobs Crawler Endpoint
 * 
 * Invocation channels:
 * 1. Automated Cron (GitHub Actions / Vercel Cron):
 *    Protected by CRON_SECRET via constant-time bearer header check.
 *    Does NOT touch the Primary Database (zero Prisma queries).
 * 2. Manual Admin Console Trigger:
 *    Protected by Clerk Admin session.
 */
async function handleCrawl(request: Request) {
  try {
    // 1. Check if caller is an automated Cron via CRON_SECRET header
    const cronAuth = verifyCronAuth(request as NextRequest);
    let isAuthorized = cronAuth.authorized;

    // 2. If not cron authenticated, check for Clerk Admin session
    if (!isAuthorized) {
      const admin = await verifyAdmin();
      if (admin) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const stats = await runGovtJobsCrawler();

    return NextResponse.json({
      success: true,
      stats: {
        totalScraped: stats.totalScraped,
        alreadyExisting: stats.alreadyExisting,
        newJobs: stats.newJobs,
        deletedExpired: stats.deletedExpired,
        missingApplyLinks: stats.missingApplyLinks,
        egressSavedMbEstimate: stats.egressSavedMbEstimate,
        durationMs: stats.durationMs
      }
    });
  } catch (error: any) {
    console.error('[GovtCrawler Route] Crawler API Error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return handleCrawl(request);
}

export async function GET(request: Request) {
  return handleCrawl(request);
}
