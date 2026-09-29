import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRadarMarkerForStartup } from "@/lib/startup-radar/location-registry";

export const dynamic = "force-dynamic";

/**
 * GET /api/map/startups/[slug]
 *
 * Returns a single startup by slug with precomputed active job count.
 * Uses indexed queries only — no LIKE '%name%' scans.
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
      select: {
        id: true,
        name: true,
        slug: true,
        logoUrl: true,
        website: true,
        domain: true,
        description: true,
        sector: true,
        fundingStage: true,
        location: true,
        area: true,
        city: true,
        latitude: true,
        longitude: true,
        employeeCountRange: true,
        verified: true,
        dataSource: true,
        activeJobCount: true,
        isDeleted: true,
        createdAt: true,
      },
    });

    if (!startup || startup.isDeleted) {
      return NextResponse.json(
        { success: false, error: "Startup not found" },
        { status: 404 }
      );
    }

    // Crawler startups: serve coordinates ONLY from a verified registry
    // location (legacy city-centroid values geocoded from job locations are
    // never exposed again). A coordinate-less crawler startup stays listable
    // but has no map marker until enrichment verifies a real office.
    const data: Record<string, any> = { ...startup };
    if (startup.dataSource === "crawler") {
      const marker = await getRadarMarkerForStartup(startup.id);
      data.latitude = marker ? marker.latitude : null;
      data.longitude = marker ? marker.longitude : null;
      if (marker && marker.city) data.city = marker.city;
      if (marker && marker.address) data.location = marker.address;
    }

    const { getEligibleStartupHiringJobs } = await import("@/lib/startup-radar/hiring");
    const hiring = await getEligibleStartupHiringJobs(data as any);

    data.currentlyHiring = hiring.currentlyHiring;
    data.hiringRoleCount = hiring.hiringRoleCount;
    data.hiringRoles = hiring.hiringRoles;
    data.hiring = hiring.currentlyHiring;
    data.activeJobCount = hiring.hiringRoleCount;
    data.createdAt = startup.createdAt.toISOString();

    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Failed to fetch startup";
    console.error("[Startup Detail API Error]:", errorMessage);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}

