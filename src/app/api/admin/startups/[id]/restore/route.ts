import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { safeErrorResponse } from "@/lib/security";
import { invalidateStartupRadarCache } from "@/lib/startup-radar/cache";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/startups/[id]/restore
 *
 * Restores a soft-deleted startup (isDeleted = false).
 * Note: Restoration does NOT automatically grant Radar eligibility (that requires
 * an eligible StartupLocation).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { admin, errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ success: false, error: "Startup ID is required" }, { status: 400 });
    }

    const startup = await prisma.startup.update({
      where: { id },
      data: {
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
        rejectionReason: null,
      },
    });

    try {
      await invalidateStartupRadarCache();
    } catch (err) {
      console.warn("[Admin Startups] Cache invalidation warning:", err);
    }

    return NextResponse.json({
      success: true,
      data: startup,
      message: "Startup restored successfully",
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to restore startup");
  }
}
