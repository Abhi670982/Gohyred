import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveJobWhereClause } from "@/lib/job-freshness";

export const dynamic = "force-dynamic";

/**
 * GET /api/map/startups/[slug]
 *
 * Returns a single startup by slug with its active job count.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;

    if (!slug) {
      return NextResponse.json(
        { success: false, error: "Slug is required" },
        { status: 400 }
      );
    }

    const startup = await prisma.startup.findUnique({
      where: { slug },
    });

    if (!startup) {
      return NextResponse.json(
        { success: false, error: "Startup not found" },
        { status: 404 }
      );
    }

    // Count active jobs matching this startup by company name
    const activeJobClause = getActiveJobWhereClause();
    const activeJobCount = await prisma.job.count({
      where: {
        AND: [
          activeJobClause,
          {
            company: {
              contains: startup.name,
              mode: "insensitive",
            },
          },
        ],
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        id: startup.id,
        name: startup.name,
        slug: startup.slug,
        logoUrl: startup.logoUrl,
        website: startup.website,
        domain: startup.domain,
        description: startup.description,
        sector: startup.sector,
        fundingStage: startup.fundingStage,
        location: startup.location,
        area: startup.area,
        city: startup.city,
        latitude: startup.latitude,
        longitude: startup.longitude,
        employeeCountRange: startup.employeeCountRange,
        verified: startup.verified,
        dataSource: startup.dataSource,
        activeJobCount,
        hiring: activeJobCount > 0,
        createdAt: startup.createdAt.toISOString(),
      },
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Failed to fetch startup";
    console.error("[Startup Detail API Error]:", errorMessage);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
