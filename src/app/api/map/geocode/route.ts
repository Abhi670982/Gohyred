import { NextRequest, NextResponse } from "next/server";
import { batchGeocodeStartups } from "@/lib/startup-radar/geocoder";

export const dynamic = "force-dynamic";

/**
 * POST /api/map/geocode
 *
 * Triggers batch geocoding for startups that are missing latitude/longitude.
 * Uses Nominatim/OpenStreetMap (no API key required).
 *
 * Rate-limited to 1 request per second per the Nominatim usage policy.
 * Processes up to 20 startups per request.
 *
 * Query Parameters:
 *   - limit (number, default 20, max 50) — how many startups to geocode
 */
export async function POST(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));

    const result = await batchGeocodeStartups(limit);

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
