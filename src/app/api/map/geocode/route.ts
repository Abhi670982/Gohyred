import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { batchGeocodeStartups } from "@/lib/startup-radar/geocoder";
import { invalidateStartupRadarCache } from "@/lib/startup-radar/cache";

export const dynamic = "force-dynamic";

/**
 * POST /api/map/geocode
 *
 * Admin-only: Triggers batch geocoding for startups missing coordinates.
 * Uses Nominatim/OpenStreetMap (no API key required).
 * Rate-limited to 1 req/sec per Nominatim usage policy.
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
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));

    const result = await batchGeocodeStartups(limit);
    await invalidateStartupRadarCache();

    return NextResponse.json({
      success: true,
      data: result,
      message: `Geocoding complete: ${result.geocoded} geocoded, ${result.failed} failed, ${result.skipped} skipped`,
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
