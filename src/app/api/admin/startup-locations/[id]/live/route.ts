import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { safeErrorResponse } from "@/lib/security";
import { invalidateStartupRadarCache } from "@/lib/startup-radar/cache";
import { isValidCoordinatePair } from "@/lib/startup-radar/classification";
import { makeStartupLiveAdmin } from "@/lib/startup-radar/admin-location-review";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/startup-locations/[id]/live
 *
 * Dedicated endpoint to Make Live or Take Offline a startup on Startup Radar.
 *
 * Rules:
 *   - MAKE LIVE (live: true) REQUIRES valid latitude and longitude.
 *   - Sets isRadarEligible = true on the primary location and ensures isDeleted = false.
 *   - TAKE OFFLINE (live: false) sets isRadarEligible = false WITHOUT deleting coordinates or address history.
 *   - Calls invalidateStartupRadarCache() to immediately synchronize Redis, L1, and Next.js public map routes.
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

    const body = await req.json();
    const shouldBeLive = Boolean(body.live);

    const startup = await prisma.startup.findUnique({
      where: { id },
      include: {
        locations: {
          orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
        },
      },
    });

    if (!startup) {
      return NextResponse.json({ success: false, error: "Startup not found" }, { status: 404 });
    }

    if (shouldBeLive) {
      const result = await makeStartupLiveAdmin(id, {
        adminId: admin.id,
        adminEmail: admin.email,
      });

      if (!result.ok) {
        return NextResponse.json({ success: false, error: result.message }, { status: 400 });
      }

      return NextResponse.json({
        success: true,
        message: result.message,
        data: { id, isLive: true },
      });
    } else {
      // TAKE OFFLINE: Set isRadarEligible = false on all locations, preserving coordinates and history
      await prisma.startupLocation.updateMany({
        where: { startupId: startup.id },
        data: {
          isRadarEligible: false,
        },
      });

      try {
        await invalidateStartupRadarCache();
      } catch (cacheErr) {
        console.warn("[Admin Live Toggle] Cache invalidation warning:", cacheErr);
      }

      const { recordStartupHistory } = await import("@/lib/startup-radar/startup-history");
      await recordStartupHistory({
        startupId: startup.id,
        startupName: startup.name,
        eventType: "STARTUP_STATUS_CHANGED",
        previousState: "LIVE",
        newState: "OFFLINE",
        details: "Startup taken offline by administrator.",
        adminId: admin.id,
        adminEmail: admin.email,
      });

      return NextResponse.json({
        success: true,
        message: "Startup taken offline from Startup Radar",
        data: {
          id: startup.id,
          isLive: false,
        },
      });
    }
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to toggle startup live status");
  }
}
