import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { listStartupHistory } from "@/lib/startup-radar/startup-history";
import { safeErrorResponse } from "@/lib/security";
import type { StartupHistoryEventType } from "@prisma/client";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/startup-locations/history
 *
 * Fetches dedicated Startup History audit logs (isolated from job history).
 */
export async function GET(req: NextRequest) {
  try {
    const { admin, errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse || !admin) {
      return errorResponse || NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const page = parseInt(searchParams.get("page") || "1", 10);
    const pageSize = parseInt(searchParams.get("limit") || "20", 10);
    const search = searchParams.get("q") || undefined;
    const eventType = (searchParams.get("eventType") || "ALL") as StartupHistoryEventType | "ALL";
    const startupId = searchParams.get("startupId") || undefined;

    const result = await listStartupHistory({
      page,
      pageSize,
      search,
      eventType,
      startupId,
    });

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to fetch startup history");
  }
}
