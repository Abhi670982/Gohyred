import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOrRebuildPublicStartups } from "@/lib/startup-radar/cache";
import { ingestStartupsFromJobs, isIngestionNeeded } from "@/lib/startup-radar/startup-ingestion";
import { getRadarMarkerByStartup } from "@/lib/startup-radar/location-registry";
import { REGIONS } from "@/lib/startup-radar/constants";

export const dynamic = "force-dynamic";

// Prevent concurrent ingestion runs
let ingestionInProgress = false;

/**
 * Emergency empty-dataset recovery.
 *
 * Only invoked when the served dataset is empty (cache miss + empty rebuild),
 * and gated by a 15-minute per-process cooldown so the startup.count() check
 * never runs on the hot path — a warm-cache request performs ZERO DB queries.
 * Runs in background — does NOT block the API response.
 */
const INGESTION_CHECK_COOLDOWN_MS = 15 * 60 * 1000;
let lastIngestionCheck = 0;

async function triggerIngestionIfNeeded(): Promise<void> {
  if (ingestionInProgress) return;
  const now = Date.now();
  if (now - lastIngestionCheck < INGESTION_CHECK_COOLDOWN_MS) return;
  lastIngestionCheck = now;
  try {
    const needed = await isIngestionNeeded();
    if (!needed) return;
    ingestionInProgress = true;
    console.log("[Startup Radar] Table empty — triggering auto-ingestion...");
    ingestStartupsFromJobs()
      .then((result) => {
        console.log(`[Startup Radar] Auto-ingestion complete: ${result.created} created, ${result.enrichmentQueued} queued for location enrichment`);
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
/**
 * Coordinate guard: Startup Radar serves Delhi NCR only. Startups whose stored
 * coordinates fall outside the NCR envelope are excluded from the public
 * dataset so no out-of-region marker can ever be displayed. Rows without
 * coordinates yet keep their existing behavior.
 */
function isWithinDelhiNcr(latitude: number | null, longitude: number | null): boolean {
  if (latitude == null || longitude == null) return true;
  const [south, west, north, east] = REGIONS["Delhi NCR"].bounds;
  return latitude >= south && latitude <= north && longitude >= west && longitude <= east;
}

/** Projection used for every public dataset rebuild. */
const PUBLIC_STARTUP_SELECT = {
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
} as const;

/**
 * Map a startup row to its public dataset entry.
 *
 * DATA-INTEGRITY RULE: crawler-discovered startups were historically stamped
 * with city-centroid coordinates geocoded from job locations (the root cause
 * of the fake clusters). Those legacy values are NEVER served again. A crawler
 * startup's coordinates come exclusively from its verified registry location
 * (isRadarEligible). Coordinate-less startups remain in the dataset for the
 * list/grid views but carry null latitude/longitude, so they produce NO map
 * marker until a real office is verified. Manually curated startups keep
 * their coordinates as before.
 */
async function buildPublicEntries(rows: Array<Record<string, any>>): Promise<any[]> {
  const crawlerRows = rows.filter((s) => s.dataSource === "crawler");
  const markers =
    crawlerRows.length > 0 ? await getRadarMarkerByStartup(crawlerRows.map((s) => s.id)) : new Map<string, any>();

  return rows
    .filter((s) => s.activeJobCount > 0)
    .map((s) => {
      const entry: Record<string, any> = { ...s };
      if (s.dataSource === "crawler") {
        const marker = markers.get(s.id);
        entry.latitude = marker ? marker.latitude : null;
        entry.longitude = marker ? marker.longitude : null;
        if (marker && marker.city) entry.city = marker.city;
        if (marker && marker.address) entry.location = marker.address;
      }
      entry.hiring = true;
      entry.createdAt = s.createdAt.toISOString();
      return entry;
    })
    .filter((s: any) => isWithinDelhiNcr(s.latitude, s.longitude));
}

async function rebuildPublicDataset(): Promise<any[]> {
  // Fetch verified startups or crawler-discovered startups (with precomputed activeJobCount)
  const startups = await prisma.startup.findMany({
    where: { OR: [{ verified: true }, { dataSource: "crawler" }] },
    orderBy: { createdAt: "desc" },
    select: PUBLIC_STARTUP_SELECT,
  });

  // If no verified startups, fallback to all startups
  if (startups.length === 0) {
    const fallback = await prisma.startup.findMany({
      orderBy: { createdAt: "desc" },
      select: PUBLIC_STARTUP_SELECT,
    });
    if (fallback.length === 0) return [];
    return buildPublicEntries(fallback as any);
  }

  return buildPublicEntries(startups as any);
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
      // Emergency recovery ONLY when the dataset is genuinely empty. Cooldown-
      // gated, so the normal hot path never touches the DB for this check.
      triggerIngestionIfNeeded();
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
