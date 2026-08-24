import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveJobWhereClause } from "@/lib/job-freshness";
import { ingestStartupsFromJobs, isIngestionNeeded } from "@/lib/startup-radar/startup-ingestion";

export const dynamic = "force-dynamic";

// Prevent concurrent ingestion runs
let ingestionInProgress = false;

/**
 * Auto-trigger ingestion when the startup table is empty.
 * Runs in background — does NOT block the API response.
 */
async function triggerIngestionIfNeeded(): Promise<void> {
  if (ingestionInProgress) return;
  try {
    const needed = await isIngestionNeeded();
    if (!needed) return;
    ingestionInProgress = true;
    console.log("[Startup Radar] Table empty — triggering auto-ingestion...");
    // Run in background (non-blocking)
    ingestStartupsFromJobs()
      .then((result) => {
        console.log(`[Startup Radar] Auto-ingestion complete: ${result.created} created, ${result.geocoded} geocoded`);
      })
      .catch((err) => {
        console.error("[Startup Radar] Auto-ingestion failed:", err);
      })
      .finally(() => {
        ingestionInProgress = false;
      });
  } catch {
    ingestionInProgress = false;
  }
}

/**
 * GET /api/map/startups
 *
 * Returns startup data with active job counts.
 *
 * PERFORMANCE FIX: Instead of N+1 queries (one per startup to count jobs),
 * we use a single batched query:
 *   1. Fetch all startups in the page
 *   2. Collect all startup names
 *   3. Run ONE aggregation query to count active jobs per company
 *   4. Map counts back to startups
 *
 * Query Parameters:
 *   - search       (string)
 *   - area         (string)
 *   - city         (string)
 *   - sector       (string)
 *   - fundingStage (string)
 *   - hiring       (boolean) — only startups with active jobs
 *   - page         (number, default 1)
 *   - limit        (number, default 50, max 100)
 */
export async function GET(req: NextRequest) {
  // Auto-trigger ingestion if startup table is empty (non-blocking)
  triggerIngestionIfNeeded();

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

    if (startups.length === 0) {
      return NextResponse.json({
        success: true,
        data: [],
        pagination: { page, limit, totalCount: 0, totalPages: 1 },
        meta: { scope: "Delhi NCR", jobSource: "existing_gohyred_jobs" },
      });
    }

    // ─── BATCHED JOB COUNT ──────────────────────────────────────────────
    // Instead of N+1 queries, use a single SQL-level aggregation.
    // We query the Job table grouped by company, then match back in memory.
    const activeJobClause = getActiveJobWhereClause();

    // Build a Prisma raw query to get counts per company name
    // Since Prisma doesn't support GROUP BY with complex WHERE directly,
    // we fetch all active jobs with just company name (lightweight select)
    // and aggregate in memory. This is O(active_jobs) not O(startups × jobs).
    const activeJobs = await prisma.job.findMany({
      where: activeJobClause,
      select: { company: true },
    });

    // Build a map of normalized company name → count
    const jobCountByCompany = new Map<string, number>();
    for (const job of activeJobs) {
      const key = job.company.toLowerCase().trim();
      jobCountByCompany.set(key, (jobCountByCompany.get(key) || 0) + 1);
    }

    // Map counts back to startups using name matching
    const startupsWithJobs = startups.map((startup) => {
      const startupNameLower = startup.name.toLowerCase().trim();

      // Try exact match first
      let activeJobCount = jobCountByCompany.get(startupNameLower) || 0;

      // If no exact match, check if any job company contains the startup name
      // or vice versa (for partial matches like "TechCorp" matching "TechCorp India")
      if (activeJobCount === 0) {
        for (const [companyName, count] of jobCountByCompany) {
          if (
            companyName.includes(startupNameLower) ||
            startupNameLower.includes(companyName)
          ) {
            // Only match if the shorter string is at least 60% of the longer
            const shorter = companyName.length < startupNameLower.length ? companyName : startupNameLower;
            const longer = companyName.length < startupNameLower.length ? startupNameLower : companyName;
            if (shorter.length / longer.length >= 0.6) {
              activeJobCount = count;
              break;
            }
          }
        }
      }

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
    });

    // Filter out non-hiring startups if requested
    const filtered = hiringOnly
      ? startupsWithJobs.filter((s) => s.hiring)
      : startupsWithJobs;

    // Adjusted totalCount when hiring filter active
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
      { success: false, error: errorMessage, data: [] },
      { status: 500 }
    );
  }
}
