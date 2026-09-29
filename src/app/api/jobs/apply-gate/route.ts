import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * POST /api/jobs/apply-gate
 * Enforces strict subscription-based access gating for Premium job portals.
 */
export async function POST(req: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const userId = user.id;

    const body = await req.json().catch(() => ({}));
    const { jobId, source, sourceCategory } = body;

    console.log("[Apply Gate Debug] Request body:", { jobId, source, sourceCategory });

    // Validate jobId is provided
    if (!jobId) {
      console.warn("[Apply Gate] Missing jobId in request:", body);
      return NextResponse.json(
        {
          success: false,
          code: "INVALID_JOB_ID",
          message: "Job ID is required",
        },
        { status: 400 }
      );
    }

    let targetJob = null;
    if (jobId) {
      // Only `applyUrl` is read from this row (line ~72). Reading the full row
      // would detoast `description` (~4.8 kB) on every apply-gate hit.
      targetJob = await prisma.job.findUnique({
        where: { id: jobId },
        select: { applyUrl: true },
      });
      console.log("[Apply Gate Debug] Job found:", !!targetJob, "ID:", jobId);
      
      // If job not found in DB and it's a temporary ID, allow with warning
      if (!targetJob && jobId.startsWith('temp-')) {
        console.log("[Apply Gate Debug] Temporary job ID - allowing direct access");
        return NextResponse.json({
          success: true,
          allowed: true,
          applyUrl: null, // Frontend should use job.applyUrl
        });
      }
    }

    const { checkJobVisitEntitlement } = await import("@/lib/entitlements");
    const entitlement = await checkJobVisitEntitlement(userId, jobId);

    if (!entitlement.allowed) {
      console.log("[Apply Gate Debug] Entitlement denied:", entitlement.code);
      return NextResponse.json(
        {
          success: false,
          allowed: false,
          code: entitlement.code,
          message: entitlement.message,
        },
        { status: 403 }
      );
    }

    console.log("[Apply Gate Debug] Success - applyUrl:", targetJob?.applyUrl || "null");
    return NextResponse.json({
      success: true,
      allowed: true,
      applyUrl: targetJob?.applyUrl || null,
    });
  } catch (error: unknown) {
    console.error("[Apply Gate Error]:", error);
    return safeErrorResponse(error, "Failed to validate portal access");
  }
}
