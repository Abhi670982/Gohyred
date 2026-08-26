import { NextRequest, NextResponse } from "next/server";
import { getMapCompanies } from "@/lib/startup-radar/company-map-service";

export const dynamic = "force-dynamic";

/**
 * GET /api/map/companies
 *
 * Query params:
 *   - city: Filter by city (e.g. "Gurugram", "Noida", "Delhi", or "all")
 *   - region: Filter by region (e.g. "Delhi NCR" or "all")
 *
 * Returns active hiring map companies with geocoded coordinates,
 * active job counts, and careers destination links.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const city = searchParams.get("city") || undefined;
    const region = searchParams.get("region") || undefined;

    const companies = await getMapCompanies({ city, region });

    return NextResponse.json({
      success: true,
      data: companies,
      meta: {
        totalCount: companies.length,
        region: region || "Delhi NCR",
        scope: "Hiring Map",
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to fetch map companies";
    console.error("[Map Companies API Error]:", message);
    return NextResponse.json(
      { success: false, error: message, data: [] },
      { status: 500 }
    );
  }
}
