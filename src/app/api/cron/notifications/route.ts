import { NextRequest, NextResponse } from "next/server";
import { runWelcomeEmailRetries } from "@/lib/notifications/scheduler";
import { verifyCronAuth } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";

/**
 * Cron endpoint for automated job notification emails.
 *
 * Protected by a shared secret (CRON_SECRET env var).
 * STRICT FAIL-CLOSED AUTHENTICATION.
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
  // Authenticate via shared secret - strictly fails closed if CRON_SECRET is not set
  const authResult = verifyCronAuth(req);
  if (!authResult.authorized) {
    return authResult.response!;
  }

  try {
    // Cron now only handles welcome email retries.
    // Job alerts are sent via admin manual trigger: POST /api/admin/notifications/job-alerts
    const result = await runWelcomeEmailRetries();

    return NextResponse.json({
      success: true,
      data: {
        welcomeRetries: result.retries,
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
