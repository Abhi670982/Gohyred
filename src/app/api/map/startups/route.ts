import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveJobWhereClause } from "@/lib/job-freshness";

export const dynamic = "force-dynamic";

/**
 * GET /api/map/startups
 *
 * Startup Radar Phase 1 — Read-only endpoint returning startup/company data
 * with active job counts derived from the existing GoHyred jobs database.
 *
 * The existing Job table remains the single source of truth for jobs.
 * Startups are matched to jobs via company name (case-insensitive).
 *
 * Query Parameters:
 *   - search   (string) — Search by startup name or description
 *   - area     (string) — Filter by area (e.g. "Koramangala")
 *   - city     (string) — Filter by city (e.g. "Delhi")
 *   - sector   (string) — Filter by sector (e.g. "FinTech")
 *   - fundingStage (string) — Filter by funding stage
 *   - hiring   (boolean) — Only return startups with active jobs
 *   - page     (number) — Page number (default: 1)
 *   - limit    (number) — Results per page (default: 50, max: 100)
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const search = searchParams.get("search") || "";
    const area = searchParams.get("area") || "";
    const city = searchParams.get("city") || "";
    const sector = searchParams.get("sector") || "";
    const fundingStage = searchParams.get("fundingStage") || "";
    const hiringOnly = searchParams.get("hiring") === "true";
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "50", 10)));

    // Build where clause for startups
    const where: any = {};

    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { sector: { contains: search, mode: "insensitive" } },
      ];
    }

    if (area) {
      where.area = { contains: area, mode: "insensitive" };
    }

    if (city) {
      where.city = { contains: city, mode: "insensitive" };
    }

    if (sector) {
      where.sector = { contains: sector, mode: "insensitive" };
    }

    if (fundingStage) {
      where.fundingStage = fundingStage;
    }

    // Fetch startups with pagination
    const [startups, totalCount] = await Promise.all([
      prisma.startup.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.startup.count({ where }),
    ]);

    // For each startup, count active jobs by matching company name
    const activeJobClause = getActiveJobWhereClause();

    const startupsWithJobs = await Promise.all(
      startups.map(async (startup) => {
        // Match jobs by company name (case-insensitive contains)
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

        return {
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
        };
      })
    );

    // Filter out startups with no jobs if hiring=true
    const filtered = hiringOnly
      ? startupsWithJobs.filter((s) => s.hiring)
      : startupsWithJobs;

    // When hiring filter is active, totalCount should reflect filtered results
    const filteredTotalCount = hiringOnly ? filtered.length : totalCount;

    return NextResponse.json({
      success: true,
      data: filtered,
      pagination: {
        page,
        limit,
        totalCount: filteredTotalCount,
        totalPages: Math.ceil(filteredTotalCount / limit) || 1,
      },
      meta: {
        scope: "Delhi NCR",
        jobSource: "existing_gohyred_jobs",
      },
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Failed to fetch startups";
    console.error("[Startup Radar API Error]:", errorMessage);

    return NextResponse.json(
      {
        success: false,
        error: errorMessage,
        data: [],
      },
      { status: 500 }
    );
  }
}
