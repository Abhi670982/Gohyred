import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getEligibleStartupHiringJobs } from "@/lib/startup-radar/hiring";

export const dynamic = "force-dynamic";

/**
 * GET /api/map/startups/[slug]/jobs
 *
 * Returns paginated active jobs for a specific startup filtered by Delhi NCR relevance
 * and the 21-day Startup Radar freshness requirement (FRESH-01).
 * Uses the canonical getEligibleStartupHiringJobs function as single source of truth.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const { searchParams } = new URL(_req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));

    if (!slug) {
      return NextResponse.json(
        { success: false, error: "Slug is required" },
        { status: 400 }
      );
    }

    const startup = await prisma.startup.findUnique({
      where: { slug },
      select: {
        id: true,
        name: true,
        logoUrl: true,
        city: true,
        area: true,
        location: true,
        latitude: true,
        longitude: true,
      },
    });

    if (!startup) {
      return NextResponse.json(
        { success: false, error: "Startup not found" },
        { status: 404 }
      );
    }

    const { jobs, totalCount } = await getEligibleStartupHiringJobs(startup, {
      page,
      limit,
      fullDetails: true,
    });

    return NextResponse.json({
      success: true,
      data: {
        startup: {
          name: startup.name,
          slug,
          logoUrl: startup.logoUrl,
        },
        jobs,
      },
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit) || 1,
      },
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Failed to fetch jobs";
    console.error("[Startup Jobs API Error]:", errorMessage);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}


