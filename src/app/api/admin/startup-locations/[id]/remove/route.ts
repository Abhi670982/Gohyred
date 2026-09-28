import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { removeStartupAdmin } from "@/lib/startup-radar/admin-location-review";
import { safeErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/startup-locations/[id]/remove
 *
 * Soft-deactivates/removes a startup from Startup Radar.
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
      if (typeof body.reason === "string" && body.reason.trim()) {
        reason = body.reason.trim();
      }
    } catch {
      // Body is optional
    }

    const result = await removeStartupAdmin(id, reason, {
      adminId: admin.id,
      adminEmail: admin.email,
    });

    if (!result.ok) {
      return NextResponse.json({ success: false, error: result.message }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      message: result.message,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to remove startup");
  }
}
