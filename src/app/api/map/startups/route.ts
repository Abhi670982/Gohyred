import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveJobWhereClause } from "@/lib/job-freshness";
import { ingestStartupsFromJobs, isIngestionNeeded } from "@/lib/startup-radar/startup-ingestion";
import { getCachedPublicStartups, setCachedPublicStartups } from "@/lib/startup-radar/cache";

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
 * Fetches all public approved startups from database and maps active job counts.
 */
async function fetchAllPublicStartupsWithJobs() {
  const startups = await prisma.startup.findMany({
    where: { verified: true },
    orderBy: { createdAt: "desc" },
  });

  if (startups.length === 0) {
    // If no verified startups yet, fallback to all startups in DB
    const fallbackStartups = await prisma.startup.findMany({
      orderBy: { createdAt: "desc" },
    });
    if (fallbackStartups.length === 0) return [];
    return processStartupsWithJobs(fallbackStartups);
  }

  return processStartupsWithJobs(startups);
}

/**
 * Maps active job counts back to startups using batched query matching
 */
async function processStartupsWithJobs(startups: any[]) {
  const activeJobClause = getActiveJobWhereClause();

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
  return startups.map((startup) => {
    const startupNameLower = startup.name.toLowerCase().trim();

    let activeJobCount = jobCountByCompany.get(startupNameLower) || 0;

    if (activeJobCount === 0) {
      for (const [companyName, count] of jobCountByCompany) {
        if (
          companyName.includes(startupNameLower) ||
          startupNameLower.includes(companyName)
        ) {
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
}

/**
 * GET /api/map/startups
 *
 * Returns public startup data with active job counts.
 * Uses a 5-minute caching layer (`getCachedPublicStartups` / `setCachedPublicStartups`).
 */
export async function GET(req: NextRequest) {
  // Auto-trigger ingestion if startup table is empty (non-blocking)
  triggerIngestionIfNeeded();

  try {
    const { searchParams } = new URL(req.url);

    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const area = (searchParams.get("area") || "").trim().toLowerCase();
    const city = (searchParams.get("city") || "").trim().toLowerCase();
    const sector = (searchParams.get("sector") || "").trim().toLowerCase();
    const fundingStage = searchParams.get("fundingStage") || "";
    const hiringOnly = searchParams.get("hiring") === "true";
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "50", 10)));

    // 1. Try retrieving public dataset from 5-minute cache layer
    let allPublicStartups = await getCachedPublicStartups<any[]>();

    // 2. On cache miss: fetch fresh data from database and update 5-minute cache
    if (!allPublicStartups) {
      allPublicStartups = await fetchAllPublicStartupsWithJobs();
      if (allPublicStartups && allPublicStartups.length > 0) {
        await setCachedPublicStartups(allPublicStartups);
      }
    }

    if (!allPublicStartups || allPublicStartups.length === 0) {
      return NextResponse.json({
        success: true,
        data: [],
        pagination: { page, limit, totalCount: 0, totalPages: 1 },
        meta: { scope: "Delhi NCR", jobSource: "existing_gohyred_jobs" },
      });
    }

    // 3. Filter the cached/fresh public dataset based on query parameters
    let filtered = allPublicStartups;

    if (search) {
      filtered = filtered.filter(
        (s) =>
          s.name.toLowerCase().includes(search) ||
          (s.description && s.description.toLowerCase().includes(search)) ||
          (s.sector && s.sector.toLowerCase().includes(search))
      );
    }

    if (area && area !== "all areas") {
      filtered = filtered.filter(
        (s) => s.area && s.area.toLowerCase().includes(area)
      );
    }

    if (city && city !== "all cities") {
      filtered = filtered.filter(
        (s) => s.city && s.city.toLowerCase().includes(city)
      );
    }

    if (sector && sector !== "all sectors") {
      filtered = filtered.filter(
        (s) => s.sector && s.sector.toLowerCase().includes(sector)
      );
    }

    if (fundingStage && fundingStage !== "All Stages") {
      filtered = filtered.filter((s) => s.fundingStage === fundingStage);
    }

    if (hiringOnly) {
      filtered = filtered.filter((s) => s.hiring);
    }

    const totalCount = filtered.length;
    const paginatedData = filtered.slice((page - 1) * limit, page * limit);

    return NextResponse.json({
      success: true,
      data: paginatedData,
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit) || 1,
      },
      meta: {
        scope: "Delhi NCR",
        jobSource: "existing_gohyred_jobs",
        cached: true,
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
