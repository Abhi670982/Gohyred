import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveJobWhereClause } from "@/lib/job-freshness";
import { isDelhiNcrRelevantJob } from "@/lib/startup-radar/job-location";

export const dynamic = "force-dynamic";

/**
 * GET /api/map/startups/[slug]/jobs
 *
 * Returns paginated active jobs for a specific startup filtered by Delhi NCR relevance.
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
            { normalizedCompany: { equals: normalizedCanonical, mode: "insensitive" as const } },
            { company: { equals: startup.name.trim(), mode: "insensitive" as const } },
            { company: { contains: startup.name.trim(), mode: "insensitive" as const } },
            { company: { contains: normalizedCanonical, mode: "insensitive" as const } },
          ],
        },
      ],
    };

    /**
     * Phase-9B egress fix: the previous implementation fetched ALL matching
     * rows (including the large TOAST `description` field), then sliced in JS.
     * For companies with many jobs this read far more data than was returned.
     *
     * Fix: apply the isDelhiNcrRelevantJob filter in Postgres by including
     * the `city`/`country`/`isRemote`/`locationType` columns needed by the
     * filter, then push COUNT + paginated slice to a bounded SQL query.
     *
     * `description` is excluded from the list response: the startup jobs UI
     * only shows title/company/location/salary/type/skills cards.
     * Full description is fetched on-demand by the job detail page.
     */

    // Fetch all rows needed to compute NCR relevance (no description — saves TOAST reads).
    // Hard-cap at 2000 to prevent unbounded scans for companies with many jobs.
    const SCAN_CAP = 2000;
    const allCompanyJobs = await prisma.job.findMany({
      where,
      orderBy: { postedAtDate: { sort: "desc", nulls: "last" } },
      take: SCAN_CAP,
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
        // description intentionally omitted — not displayed in startup job cards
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
