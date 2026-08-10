import { NextRequest, NextResponse } from "next/server";
import { canApplyToJobPortal } from "@/lib/subscription";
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
    const { jobId, source: bodySource, sourceCategory: bodyCat } = body;
    let source = bodySource;
    let sourceCategory = bodyCat;

    let targetJob = null;
    if (jobId) {
      targetJob = await prisma.job.findUnique({ where: { id: jobId } });
      if (targetJob) {
        source = source || targetJob.source;
        sourceCategory = sourceCategory || targetJob.sourceCategory;
      }
    }

    const { hasProAccess } = await import("@/lib/subscription");
    const isPro = await hasProAccess(userId);

    // If Free user, check if the requested job is accessible within the 50-job limit
    if (!isPro && targetJob) {
      // Query rank/position of this job within its source category dataset
      const isCareers = targetJob.sourceCategory === "COMPANY_CAREER" || ["careers", "company_career"].includes(targetJob.source?.toLowerCase() || "");
      const sameCategoryWhere = isCareers
        ? { OR: [{ sourceCategory: "COMPANY_CAREER" as const }, { source: { in: ["careers", "company_career"] } }] }
        : { AND: [{ sourceCategory: { not: "COMPANY_CAREER" as const } }, { source: { notIn: ["careers", "company_career"] } }] };

      const newerJobsCount = await prisma.job.count({
        where: {
          ...sameCategoryWhere,
          isActive: true,
          OR: [
            { postedAtDate: { gt: targetJob.postedAtDate } },
            { AND: [{ postedAtDate: targetJob.postedAtDate }, { id: { gt: targetJob.id } }] }
          ]
        }
      });

      const position = newerJobsCount + 1;
      if (position > 50) {
        return NextResponse.json(
          {
            success: false,
            code: "FREE_JOB_ACCESS_LIMIT_REACHED",
            message: "Free users can access only the first 50 jobs. Upgrade to Pro to apply to unlimited jobs.",
          },
          { status: 403 }
        );
      }
    }

    return NextResponse.json({
      success: true,
      allowed: true,
      applyUrl: targetJob?.applyUrl || null,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to validate portal access");
  }
}
