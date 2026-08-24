import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveJobWhereClause } from "@/lib/job-freshness";

export const dynamic = "force-dynamic";

/**
 * GET /api/map/job-pulse
 *
 * Returns recent active jobs from Delhi NCR startups, sorted latest-first.
 * Each job includes startup context (sector, area) if a matching startup exists.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));

    // First, get all Delhi NCR startups to build company name list
    const delhiNcrCities = ["Delhi", "Gurugram", "Gurgaon", "Noida", "Faridabad", "Ghaziabad"];
    const startups = await prisma.startup.findMany({
      where: {
        city: { in: delhiNcrCities, mode: "insensitive" },
      },
      select: {
        name: true,
        slug: true,
        sector: true,
        area: true,
        logoUrl: true,
      },
    });

    if (startups.length === 0) {
      return NextResponse.json({
        success: true,
        data: [],
        meta: { totalStartups: 0, scope: "Delhi NCR" },
      });
    }

    // Build a map for quick lookup
    const startupMap = new Map(
      startups.map((s) => [s.name.toLowerCase(), s])
    );

    // Get active jobs — use a broad company-name-in-startups filter
    // Since Prisma doesn't support OR-contains efficiently for large lists,
    // we fetch recent active jobs and filter in-memory
    const activeJobClause = getActiveJobWhereClause();
    const recentJobs = await prisma.job.findMany({
      where: activeJobClause,
      orderBy: { postedAtDate: { sort: "desc", nulls: "last" } },
      take: 200, // fetch more to filter
      select: {
        id: true,
        title: true,
        company: true,
        companyLogo: true,
        location: true,
        locationType: true,
        postedAt: true,
        postedAtDate: true,
        source: true,
        applyUrl: true,
        sourceId: true,
        sourceUrl: true,
        category: true,
        type: true,
        skills: true,
      },
    });

    // Filter to only jobs whose company matches a Delhi NCR startup
    const matchedJobs: Array<{
      id: string;
      title: string;
      company: string;
      companyLogo: string | null;
      location: string | null;
      locationType: string;
      postedAt: string;
      postedAtDate: Date | null;
      source: string | null;
      applyUrl: string | null;
      sourceId: string | null;
      sourceUrl: string | null;
      category: string;
      type: string;
      skills: string[];
      startup: { name: string; slug: string; sector: string | null; area: string | null; logoUrl: string | null } | null;
    }> = [];

    for (const job of recentJobs) {
      // Check if this job's company matches any startup (case-insensitive)
      for (const [lowerName, startup] of startupMap) {
        if (
          job.company.toLowerCase().includes(lowerName) ||
          lowerName.includes(job.company.toLowerCase())
        ) {
          matchedJobs.push({ ...job, startup });
          break;
        }
      }
      if (matchedJobs.length >= limit) break;
    }

    return NextResponse.json({
      success: true,
      data: matchedJobs,
      meta: {
        totalStartups: startups.length,
        scope: "Delhi NCR",
      },
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Failed to fetch job pulse";
    console.error("[Job Pulse API Error]:", errorMessage);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
