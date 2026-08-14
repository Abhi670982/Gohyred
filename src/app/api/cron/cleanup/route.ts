import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import crypto from "crypto";
import { MAX_JOB_AGE_DAYS } from "@/lib/job-freshness";

export const dynamic = "force-dynamic";

function isTimingSafeMatch(input: string | null | undefined, expected: string | undefined): boolean {
  if (!expected) return true;
  if (!input) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Scheduled Database Cleanup Job
 * - Soft-expires stale/expired jobs (isActive = false) using the SAME canonical
 *   eligibility rule as the APIs (see src/lib/job-freshness.ts).
 * - Hard-deletes unreferenced jobs older than 30 days
 */
export async function POST(req: NextRequest) {
  try {
    const secret = req.headers.get("x-cron-secret") || req.nextUrl.searchParams.get("secret") || req.headers.get("authorization")?.replace("Bearer ", "");
    const expectedSecret = process.env.CRON_SECRET;
    if (!isTimingSafeMatch(secret, expectedSecret)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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

    console.log(`[Cleanup Cron] Complete. Soft-expired ${softExpired.count} jobs (${MAX_JOB_AGE_DAYS}-day canonical rule). Hard-deleted ${deletedJobs.count} jobs and ${deletedUserJobs.count} user associations (30-day rule).`);

    return NextResponse.json({
      success: true,
      softExpiredCanonicalCount: softExpired.count,
      hardDeleted30DaysUserJobsCount: deletedUserJobs.count,
      hardDeleted30DaysJobsCount: deletedJobs.count,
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
