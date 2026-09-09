import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { processGeocodeBacklog } from "@/lib/startup-radar/location-registry";
import { invalidateStartupRadarCache } from "@/lib/startup-radar/cache";

export const dynamic = "force-dynamic";

/**
 * POST /api/map/geocode?limit=N
 *
 * Admin-only: Retries geocoding for verified, street-level registry locations
 * whose earlier geocode failed (transient Nominatim/network errors).
 *
 * NOTE: this endpoint NEVER geocodes city text and NEVER invents coordinates —
 * it only resolves addresses that were already verified from company websites.
 * (Job-city geocoding was removed from the pipeline entirely; see
 * src/lib/startup-radar/location-registry.ts.)
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));

    const result = await processGeocodeBacklog(limit);

    // Single cache invalidation when any location gained a coordinate.
    if (result.geocoded > 0) {
      await invalidateStartupRadarCache();
    }

    return NextResponse.json({
      success: true,
      data: result,
      message: `Geocode backlog: ${result.geocoded} geocoded, ${result.failed} failed, ${result.markersChanged} markers updated`,
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Geocoding failed";
    console.error("[Geocode API Error]:", errorMessage);
    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    );
  }
}
