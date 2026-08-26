import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { runAdminJobAlert } from "@/lib/notifications/scheduler";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/notifications/job-alerts
 *
 * Manually trigger job alert emails for all eligible users.
 * Admin-only endpoint — non-admin users receive 403.
 *
 * Features:
 * - Reuses existing findRelevantNewJobs + sendJobAlertEmail
 * - Department-first DB filtering
 * - EmailLog deduplication prevents duplicate emails
 * - Execution lock prevents double-trigger
 * - Batch processing (100 users per batch)
 * - One user's failure doesn't stop others
 */
export async function POST(req: NextRequest) {
  try {
    // Admin authorization
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json(
        { success: false, error: "Forbidden — admin access required" },
        { status: 403 }
      );
    }

    console.log(`[ADMIN JOB ALERT] Triggered by admin: ${admin.email}`);

    // Run the admin job alert trigger
    const result = await runAdminJobAlert();

    return NextResponse.json({
      success: true,
      data: {
        totalEligible: result.totalEligible,
        processed: result.processed,
        emailsSent: result.emailsSent,
        emailsSkippedNoJobs: result.emailsSkippedNoJobs,
        emailsSkippedAlreadyNotified: result.emailsSkippedAlreadyNotified,
        emailsFailed: result.emailsFailed,
        errorCount: result.errors.length,
        errors: result.errors.slice(0, 10), // Cap error details to avoid huge payloads
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    // Handle lock contention (another admin trigger is already running)
    if (err.message?.includes("already running")) {
      return NextResponse.json(
        { success: false, error: err.message },
        { status: 429 }
      );
    }

    console.error("[ADMIN JOB ALERT] Unhandled error:", err);
    return safeErrorResponse(err, "Failed to trigger job alerts");
  }
}
