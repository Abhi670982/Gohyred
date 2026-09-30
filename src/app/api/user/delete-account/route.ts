import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser, safeErrorResponse } from "@/lib/security/require-auth";
import { requireRecentAuth } from "@/lib/security/step-up";
import { assertTrustedOrigin } from "@/lib/security/origin";
import { recordSecurityEvent, SecurityEventType } from "@/lib/security/security-events";
import { getTrustedClientIp } from "@/lib/security/client-ip";
import { clerkClient } from "@clerk/nextjs/server";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/user/delete-account
 * Secure Permanent Account Deletion Workflow:
 * 1. Authenticate session server-side via Clerk.
 * 2. Require a RECENT authentication (step-up). Permanent, irreversible
 *    destruction must not be reachable from a long-lived hijacked session.
 * 3. Delete all user-owned database records (Profile, Resumes, Analyses, Saved Jobs, Applications, Usages, Activities, Crawl State, Reports).
 * 4. Delete Clerk user account using Clerk Server SDK.
 */
export async function DELETE(req: NextRequest) {
  try {
    const csrf = assertTrustedOrigin(req);
    if (csrf) return csrf;

    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const stale = await requireRecentAuth();
    if (stale) return stale;

    const userId = user.id;
    const clerkUserId = user.clerkId;

    console.log(`[Account Deletion] Initiating permanent account deletion for user: ${userId} (Clerk: ${clerkUserId})`);

    // Perform database deletion in a transaction for data integrity
    await prisma.$transaction([
      prisma.savedJob.deleteMany({ where: { userId } }),
      prisma.application.deleteMany({ where: { userId } }),
      prisma.activity.deleteMany({ where: { userId } }),
      prisma.userUsage.deleteMany({ where: { userId } }),
      prisma.userJob.deleteMany({ where: { userId } }),
      prisma.userCrawlState.deleteMany({ where: { userId } }),
      prisma.resumeParsingLog.deleteMany({ where: { userId } }),
      prisma.report.deleteMany({ where: { userId } }),
      prisma.profile.deleteMany({ where: { userId } }),
      prisma.subscription.deleteMany({ where: { userId } }),
      prisma.user.delete({ where: { id: userId } }),
    ]);

    console.log(`[Account Deletion] Database records successfully erased for user: ${userId}`);

    // Delete identity record in Clerk
    if (clerkUserId) {
      try {
        const client = await clerkClient();
        await client.users.deleteUser(clerkUserId);
        console.log(`[Account Deletion] Clerk user successfully deleted: ${clerkUserId}`);
      } catch (clerkErr: any) {
        console.error("[Account Deletion] Warning: Clerk user deletion failed or user already removed:", clerkErr?.message || clerkErr);
      }
    }

    await recordSecurityEvent({
      type: SecurityEventType.ACCOUNT_DELETED,
      outcome: "success",
      userId,
      clerkUserId,
      ip: getTrustedClientIp(req),
      metadata: { scope: "self_service_full_erasure" },
    });

    return NextResponse.json({
      success: true,
      message: "Your account and all associated data have been permanently deleted.",
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to delete account permanently");
  }
}
