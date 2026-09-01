import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getActiveJobWhereClause } from "@/lib/job-freshness";
import { getOrRebuildPublicStartups } from "@/lib/startup-radar/cache";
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
 * Build the complete public startup dataset from DB.
 * This is the REBUILD function — only called on cache miss or stale cache.
 *
 * Uses precomputed activeJobCount on Startup records.
 * NO request-time startup × jobs matching.
 */
async function rebuildPublicDataset(): Promise<any[]> {
  // Fetch verified startups or crawler-discovered startups (with precomputed activeJobCount)
  const startups = await prisma.startup.findMany({
    where: { OR: [{ verified: true }, { dataSource: "crawler" }] },
    orderBy: { createdAt: "desc" },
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

  // If no verified startups, fallback to all startups
  if (startups.length === 0) {
    const fallback = await prisma.startup.findMany({
      orderBy: { createdAt: "desc" },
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
    if (fallback.length === 0) return [];
    return fallback
      .filter((s) => s.activeJobCount > 0)
      .map((s) => ({
        ...s,
        activeJobCount: s.activeJobCount,
        hiring: true,
        createdAt: s.createdAt.toISOString(),
      }));
  }

  return startups
    .filter((s) => s.activeJobCount > 0)
    .map((s) => ({
      ...s,
      activeJobCount: s.activeJobCount,
      hiring: true,
      createdAt: s.createdAt.toISOString(),
    }));
}

/**
 * GET /api/map/startups
 *
 * Returns public startup data with active job counts.
 *
 * Architecture:
 *   - L1: In-memory cache (sub-ms)
 *   - L2: Redis cache (shared)
 *   - L3: Controlled DB rebuild (only on cache miss/stale)
 *
 * Normal cache hit: PostgreSQL = 0 queries
 * Cache miss: single controlled rebuild
 * Stale cache: serve stale + background rebuild
 */
export async function GET(req: NextRequest) {
  // Auto-trigger ingestion if table empty (non-blocking)
  triggerIngestionIfNeeded();

  try {
    const { searchParams } = new URL(req.url);

    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const area = (searchParams.get("area") || "").trim().toLowerCase();
    const city = (searchParams.get("city") || "").trim().toLowerCase();
    const sector = (searchParams.get("sector") || "").trim().toLowerCase();
    const fundingStage = searchParams.get("fundingStage") || "";
    const hiringOnly = searchParams.get("hiring") === "true";
    // mode=dataset returns ALL filtered startups (no pagination) — used by the map
    // on initial load to ensure every eligible startup is displayed.
    const mode = searchParams.get("mode") || "paginated";
    const isDatasetMode = mode === "dataset";
    const page = isDatasetMode ? 1 : Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = isDatasetMode ? 99999 : Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "50", 10)));

    // Get cached or rebuilt dataset (single-flight protected)
    const allPublicStartups = await getOrRebuildPublicStartups(rebuildPublicDataset);

    if (!allPublicStartups || allPublicStartups.length === 0) {
      return NextResponse.json({
        success: true,
        data: [],
        pagination: { page, limit, totalCount: 0, totalPages: 1 },
        meta: { scope: "Delhi NCR", jobSource: "precomputed" },
      });
    }

    // Filter the cached dataset (all in-memory, no DB)
    let filtered = allPublicStartups;

    if (search) {
      filtered = filtered.filter(
        (s: any) =>
          s.name.toLowerCase().includes(search) ||
          (s.description && s.description.toLowerCase().includes(search)) ||
          (s.sector && s.sector.toLowerCase().includes(search))
      );
    }

    // Filter by city (reliable — populated during ingestion)
    // The "area" frontend filter maps to city names: Delhi, Gurugram, etc.
    // Also support the "area" param as fallback for manually-set area fields.
    const regionFilter = area && area !== "all areas" ? area : (city && city !== "all cities" ? city : "");
    if (regionFilter) {
      filtered = filtered.filter(
        (s: any) => {
          // Primary: match against city field (reliable, populated during ingestion)
          if (s.city && s.city.toLowerCase().includes(regionFilter)) return true;
          // Fallback: match against area field (for manually-set startups)
          if (s.area && s.area.toLowerCase().includes(regionFilter)) return true;
          return false;
        }
      );
    }

    if (sector && sector !== "all sectors") {
      filtered = filtered.filter(
        (s: any) => s.sector && s.sector.toLowerCase().includes(sector)
      );
    }

    if (fundingStage && fundingStage !== "All Stages") {
      filtered = filtered.filter((s: any) => s.fundingStage === fundingStage);
    }

    if (hiringOnly) {
      filtered = filtered.filter((s: any) => s.hiring);
    }

    const totalCount = filtered.length;

    if (isDatasetMode) {
      // Dataset mode: return ALL filtered startups (for map initial load)
      return NextResponse.json({
        success: true,
        data: filtered,
        pagination: {
          page: 1,
          limit: totalCount,
          totalCount,
          totalPages: 1,
        },
        meta: {
          scope: "Delhi NCR",
          jobSource: "precomputed",
          cached: true,
          mode: "dataset",
        },
      });
    }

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
        jobSource: "precomputed",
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
