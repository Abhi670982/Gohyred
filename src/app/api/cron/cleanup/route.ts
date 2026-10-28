import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MAX_JOB_AGE_DAYS } from "@/lib/job-freshness";
import { verifyCronAuth } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";

/**
 * Scheduled Database Cleanup Job
 * - Soft-expires stale/expired jobs (isActive = false) using the SAME canonical
 *   eligibility rule as the APIs (see src/lib/job-freshness.ts).
 * - Hard-deletes unreferenced jobs older than 30 days
 */
export async function POST(req: NextRequest) {
  try {
    const authResult = verifyCronAuth(req);
    if (!authResult.authorized) {
      return authResult.response!;
    }

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - MAX_JOB_AGE_DAYS * 24 * 60 * 60 * 1000);

    console.log(`[Cleanup Cron] Executing lifecycle cleanup. Soft-expire cutoff: ${MAX_JOB_AGE_DAYS} days (${thirtyDaysAgo.toISOString()}), Hard-delete cutoff: 30 days (${thirtyDaysAgo.toISOString()})`);

    // Step 1: Soft-expire jobs that are no longer eligible under the canonical
    // rule — explicitly expired, or stale (no expiry set + older than the max
    // job age). This matches getActiveJobWhereClause() used by every API.
    const softExpired = await prisma.job.updateMany({
      where: {
        isActive: true,
        OR: [
          { expiresAt: { lte: now } },
          {
            AND: [
              { expiresAt: null },
              { postedAtDate: { lt: thirtyDaysAgo } },
            ],
          },
          // Dateless jobs (source provided no posting date): expire when the
          // job was fetched more than the max age ago — crawl time is only used
          // to bound dateless visibility, never as the posting date.
          {
            AND: [
              { expiresAt: null },
              { postedAtDate: null },
              { fetchedAt: { lt: thirtyDaysAgo } },
            ],
          },
        ],
      },
      data: {
        isActive: false,
      },
    });

    // Step 2: Delete UserJob associations for jobs older than 30 days
    const deletedUserJobs = await prisma.userJob.deleteMany({
      where: {
        job: {
          postedAtDate: { lt: thirtyDaysAgo },
        },
      },
    });

    // Step 3: Hard-delete unreferenced global Job records older than 30 days
    const deletedJobs = await prisma.job.deleteMany({
      where: {
        postedAtDate: { lt: thirtyDaysAgo },
        userJobs: { none: {} },
        savedJobs: { none: {} },
        applications: { none: {} },
      },
    });

    // Step 4: Prune expired/revoked admin MFA elevation sessions older than
    // 24 hours (keeps admin_mfa_sessions lean; see src/lib/admin-mfa.ts).
    const { pruneExpiredMfaSessions } = await import("@/lib/admin-mfa");
    const prunedMfaSessions = await pruneExpiredMfaSessions();

    // Step 5: Invalidate the jobs cache + refresh Startup Radar counts after
    // job rows changed. Previously this route mutated jobs with NO cache bump,
    // so freshly-expired/deleted jobs kept serving from cache.
    if (softExpired.count > 0 || deletedJobs.count > 0) {
      try {
        const { invalidateJobsCacheAfterMutation } = await import("@/lib/jobs-cache");
        await invalidateJobsCacheAfterMutation({ careers: true, portals: true });
      } catch (cacheErr: any) {
        console.warn("[Cleanup Cron] Jobs cache invalidation failed:", cacheErr?.message);
      }
    }
    if (softExpired.count > 0 || deletedJobs.count > 0) {
      try {
        const { refreshAllActiveJobCounts } = await import("@/lib/startup-radar/startup-ingestion");
        await refreshAllActiveJobCounts();
      } catch (countErr: any) {
        console.warn("[Cleanup Cron] Startup Radar count refresh failed:", countErr?.message);
      }
    }

    console.log(`[Cleanup Cron] Complete. Soft-expired ${softExpired.count} jobs (${MAX_JOB_AGE_DAYS}-day canonical rule). Hard-deleted ${deletedJobs.count} jobs and ${deletedUserJobs.count} user associations (30-day rule). Pruned ${prunedMfaSessions} MFA sessions.`);

    return NextResponse.json({
      success: true,
      softExpiredCanonicalCount: softExpired.count,
      hardDeleted30DaysUserJobsCount: deletedUserJobs.count,
      hardDeleted30DaysJobsCount: deletedJobs.count,
      prunedMfaSessions: prunedMfaSessions,
      executedAt: now.toISOString(),
    });
  } catch (error: any) {
    console.error("[Cleanup Cron] Cron handler failed:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to execute cleanup" },
      { status: 500 }
    );
  }
}

// GET support for easy testing/webhooks
export async function GET(req: NextRequest) {
  return POST(req);
}
