import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { safeErrorResponse } from "@/lib/security";
import { invalidateStartupRadarCache } from "@/lib/startup-radar/cache";
import { isValidCoordinatePair } from "@/lib/startup-radar/classification";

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
      // Find candidate location with valid coordinates
      const candidateLocation =
        startup.locations.find((l) => isValidCoordinatePair(l.latitude, l.longitude)) || null;

      const lat = candidateLocation?.latitude ?? startup.latitude ?? null;
      const lng = candidateLocation?.longitude ?? startup.longitude ?? null;

      if (!isValidCoordinatePair(lat, lng)) {
        return NextResponse.json(
          {
            success: false,
            error: "Latitude and longitude are required before this startup can be made live.",
          },
          { status: 400 }
        );
      }

      const now = new Date();

      if (candidateLocation) {
        await prisma.startupLocation.update({
          where: { id: candidateLocation.id },
          data: {
            isRadarEligible: true,
            isPrimary: true,
            verified: true,
            lastVerifiedAt: now,
            verifiedByAdminId: admin.id,
            verifiedByAdminEmail: admin.email,
          },
        });
      } else {
        // Create new primary manual StartupLocation with the startup's existing coordinates
        await prisma.startupLocation.create({
          data: {
            startupId: startup.id,
            address: startup.area || startup.location || startup.city || "Delhi NCR",
            streetAddress: startup.area || startup.location || startup.city || "Delhi NCR",
            city: startup.city,
            country: "India",
            latitude: lat!,
            longitude: lng!,
            source: "MANUAL",
            precision: "EXACT_ADDRESS",
            confidence: 0.95,
            verified: true,
            isPrimary: true,
            isRadarEligible: true,
            verifiedByAdminId: admin.id,
            verifiedByAdminEmail: admin.email,
            lastVerifiedAt: now,
          },
        });
      }

      // Restore startup if previously soft-deleted
      if (startup.isDeleted) {
        await prisma.startup.update({
          where: { id: startup.id },
          data: {
            isDeleted: false,
            deletedAt: null,
            deletedBy: null,
          },
        });
      }
    } else {
      // TAKE OFFLINE: Set isRadarEligible = false on all locations, preserving coordinates and history
      await prisma.startupLocation.updateMany({
        where: { startupId: startup.id },
        data: {
          isRadarEligible: false,
        },
      });
    }

    // Invalidate Startup Radar caches
    try {
      await invalidateStartupRadarCache();
    } catch (cacheErr) {
      console.warn("[Admin Live Toggle] Cache invalidation warning:", cacheErr);
    }

    return NextResponse.json({
      success: true,
      message: shouldBeLive
        ? "Startup is now live on Startup Radar"
        : "Startup taken offline from Startup Radar",
      data: {
        id: startup.id,
        isLive: shouldBeLive,
      },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to toggle startup live status");
  }
}
