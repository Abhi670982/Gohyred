import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { safeErrorResponse } from "@/lib/security";
import { invalidateStartupRadarCache } from "@/lib/startup-radar/cache";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/startups/[id]/remove
 *
 * Dedicated soft-delete endpoint with optional reason recording.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { admin, errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse || !admin) {
      return errorResponse || NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ success: false, error: "Startup ID is required" }, { status: 400 });
    }

    let reason: string | null = null;
    try {
      const body = await req.json();
      if (typeof body?.reason === "string" && body.reason.trim()) {
        reason = body.reason.trim();
      }
    } catch {}

    const startup = await prisma.startup.update({
      where: { id },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: admin.email || admin.id,
        rejectionReason: reason,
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
      message: "Startup removed (soft-deleted) successfully",
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to remove startup");
  }
}
