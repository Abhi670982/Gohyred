import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getStartupRadarActiveJobWhereClause } from "@/lib/startup-radar/job-freshness";
import { isDelhiNcrRelevantJob } from "@/lib/startup-radar/job-location";
import { normalizeCompanyName } from "@/lib/startup-radar/company-normalizer";

export const dynamic = "force-dynamic";

/** Hard safety limit to prevent unbounded memory allocation per company */
const MAX_CANDIDATE_JOBS = 200;

/**
 * GET /api/map/startups/[slug]/jobs
 *
 * Returns paginated active jobs for a specific startup filtered by Delhi NCR relevance
 * and the 21-day Startup Radar freshness requirement (FRESH-01).
 * Uses indexed normalizedCompany field for fast matching and shared isDelhiNcrRelevantJob classifier.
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
    const rawLower = startup.name.toLowerCase().trim();
    const normalizedCanonical = normalizeCompanyName(startup.name);
    const companyKeys = Array.from(new Set([rawLower, normalizedCanonical].filter(Boolean)));

    const activeJobClause = getStartupRadarActiveJobWhereClause();
    const where = {
      AND: [
        activeJobClause,
        {
          OR: [
            { normalizedCompany: { in: companyKeys } },
            { normalizedCompany: { equals: normalizedCanonical, mode: "insensitive" as const } },
            { company: { equals: startup.name.trim(), mode: "insensitive" as const } },
          ],
        },
      ],
    };

    const allCompanyJobs = await prisma.job.findMany({
      where,
      orderBy: { postedAtDate: { sort: "desc", nulls: "last" } },
      take: MAX_CANDIDATE_JOBS,
      select: {
        id: true,
        title: true,
        company: true,
        normalizedCompany: true,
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
      },
    });

    const ncrRelevantJobs = allCompanyJobs.filter((job) => {
      // Must belong to this canonical company
      const jobCanonical = normalizeCompanyName(job.normalizedCompany) || normalizeCompanyName(job.company);
      if (jobCanonical !== normalizedCanonical && job.company.toLowerCase().trim() !== rawLower) {
        return false;
      }
      return isDelhiNcrRelevantJob(job);
    });

    const totalCount = ncrRelevantJobs.length;
    const jobs = ncrRelevantJobs.slice((page - 1) * limit, page * limit);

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
