import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveJobWhereClause } from "@/lib/job-freshness";

export const dynamic = "force-dynamic";

/**
 * GET /api/map/startups/[slug]/jobs
 *
 * Returns paginated active jobs for a specific startup.
 * Uses indexed normalizedCompany field for fast matching — no LIKE '%name%' scans.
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
      select: { id: true, name: true, logoUrl: true },
    });

    if (!startup) {
      return NextResponse.json(
        { success: false, error: "Startup not found" },
        { status: 404 }
      );
    }

    // Match against canonical normalized company, raw lowercase, and exact company name
    const { normalizeCompanyName } = await import("@/lib/startup-radar/company-normalizer");
    const rawLower = startup.name.toLowerCase().trim();
    const normalizedCanonical = normalizeCompanyName(startup.name);
    const companyKeys = Array.from(new Set([rawLower, normalizedCanonical].filter(Boolean)));

    const activeJobClause = getActiveJobWhereClause();
    const where = {
      AND: [
        activeJobClause,
        {
          OR: [
            { normalizedCompany: { in: companyKeys } },
            { company: { equals: startup.name.trim(), mode: "insensitive" as const } },
          ],
        },
      ],
    };

    const [jobs, totalCount] = await Promise.all([
      prisma.job.findMany({
        where,
        orderBy: { postedAtDate: { sort: "desc", nulls: "last" } },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          title: true,
          company: true,
          companyLogo: true,
          companyColor: true,
          location: true,
          locationType: true,
          experience: true,
          experienceLevel: true,
          type: true,
          skills: true,
          postedAt: true,
          postedAtDate: true,
          category: true,
          source: true,
          applyUrl: true,
          sourceId: true,
          sourceUrl: true,
          city: true,
          country: true,
          isRemote: true,
          salary: true,
          salaryMin: true,
          salaryMax: true,
          salaryCurrency: true,
          salaryPeriod: true,
          description: true,
        },
      }),
      prisma.job.count({ where }),
    ]);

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
