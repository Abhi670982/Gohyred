import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { runNotificationScheduler } from "@/lib/notifications/scheduler";

export const dynamic = "force-dynamic";

/**
 * Cron endpoint for automated job notification emails.
 *
 * Protected by a shared secret (CRON_SECRET env var).
 * Designed to be called hourly by Vercel Cron or GitHub Actions.
 *
 * Each user is evaluated independently based on their own lastJobEmailSentAt.
 * Only users with relevant new jobs receive emails.
 */
export async function GET(req: NextRequest) {
  return handleNotificationCron(req);
}

export async function POST(req: NextRequest) {
  return handleNotificationCron(req);
}

async function handleNotificationCron(req: NextRequest) {
  // Authenticate via shared secret
  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret) {
    const provided = authHeader?.replace("Bearer ", "") || "";
    const expected = Buffer.from(cronSecret);
    const actual = Buffer.from(provided);

    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
  }

  try {
    const result = await runNotificationScheduler();

    return NextResponse.json({
      success: true,
      data: {
        totalEligible: result.totalEligible,
        processed: result.processed,
        emailsSent: result.emailsSent,
        emailsSkippedNoJobs: result.emailsSkippedNoJobs,
        emailsFailed: result.emailsFailed,
        welcomeRetries: result.welcomeRetries,
        errorCount: result.errors.length,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error("[Cron] Notification scheduler error:", err);
    return NextResponse.json(
      {
        success: false,
        error: err.message || "Internal server error",
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
