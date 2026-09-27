import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getStartupRadarActiveJobWhereClause } from "@/lib/startup-radar/job-freshness";

export const dynamic = "force-dynamic";

/** Simple in-memory cache for job pulse (5-min TTL) */
let pulseCache: { data: any; cachedAt: number } | null = null;
const PULSE_TTL_MS = 5 * 60 * 1000;

/**
 * GET /api/map/job-pulse
 *
 * Returns recent active jobs from Delhi NCR startups, sorted latest-first.
 * Enforces the 21-day Startup Radar freshness requirement (FRESH-01).
 * Uses normalizedCompany for startup matching (indexed, no LIKE).
 * Light in-memory cache to avoid repeated heavy queries.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));

    // Check in-memory cache
    if (pulseCache && Date.now() - pulseCache.cachedAt < PULSE_TTL_MS) {
      return NextResponse.json({
        success: true,
        data: pulseCache.data.slice(0, limit),
        meta: { cached: true },
      });
    }

    // Get Delhi NCR startups (small dataset, indexed on city)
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

    // Build a map of normalizedCompany → startup for O(1) lookup
    const startupByNormalizedName = new Map<string, typeof startups[0]>();
    for (const startup of startups) {
      startupByNormalizedName.set(startup.name.toLowerCase().trim(), startup);
    }

    if (startups.length === 0) {
      return NextResponse.json({
        success: true,
        data: [],
        meta: { totalStartups: 0, scope: "Delhi NCR" },
      });
    }

    // Get recent active jobs (limited to 300)
    const activeJobClause = getStartupRadarActiveJobWhereClause();
    const recentJobs = await prisma.job.findMany({
      where: activeJobClause,
      orderBy: { postedAtDate: { sort: "desc", nulls: "last" } },
      take: 300,
      select: {
        id: true,
        title: true,
        company: true,
        companyLogo: true,
        normalizedCompany: true,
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

    // Match jobs to startups using indexed normalizedCompany (O(1) per job)
    const matchedJobs: any[] = [];
    for (const job of recentJobs) {
      const nc = job.normalizedCompany || job.company.toLowerCase().trim();
      const startup = startupByNormalizedName.get(nc);
      if (startup) {
        const { normalizedCompany: _, ...jobData } = job;
        matchedJobs.push({ ...jobData, startup });
      }
      if (matchedJobs.length >= 50) break; // Cap at 50 for response
    }

    // Cache the result
    pulseCache = { data: matchedJobs, cachedAt: Date.now() };

    return NextResponse.json({
      success: true,
      data: matchedJobs.slice(0, limit),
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
