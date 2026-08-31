import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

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
        createdAt: true,
      },
    });

    if (!startup) {
      return NextResponse.json(
        { success: false, error: "Startup not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        ...startup,
        hiring: startup.activeJobCount > 0,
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
