import { NextRequest, NextResponse } from "next/server";
import { ingestStartupsFromJobs, isIngestionNeeded } from "@/lib/startup-radar/startup-ingestion";
import { getPublicStartupsDataset } from "@/lib/startup-radar/service";
import { invalidateStartupRadarCache, getSyncCacheMeta } from "@/lib/startup-radar/cache";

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

    const refresh = searchParams.get("refresh") === "true";
    if (refresh) {
      await invalidateStartupRadarCache();
    }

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
    const allPublicStartups = await getPublicStartupsDataset();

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

    // Generate ETag from cache timestamp + filtered count + query parameters
    const cacheMeta = getSyncCacheMeta();
    const queryHash = Buffer.from(
      `${search}:${regionFilter}:${sector}:${fundingStage}:${hiringOnly}:${mode}:${page}:${limit}`
    ).toString("base64url");
    const etag = `W/"sr-${cacheMeta.cachedAt || 0}-${totalCount}-${queryHash}"`;

    // Check If-None-Match header for HTTP 304 Not Modified (0 bytes body, zero egress)
    const ifNoneMatch = req.headers.get("if-none-match");
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          "ETag": etag,
          "Cache-Control": isDatasetMode
            ? "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400"
            : "public, max-age=120, s-maxage=1800, stale-while-revalidate=86400",
        },
      });
    }

    if (isDatasetMode) {
      // Dataset mode: return ALL filtered startups (for map initial load)
      const response = NextResponse.json({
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
      response.headers.set("ETag", etag);
      response.headers.set("Cache-Control", "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400");
      return response;
    }

    const paginatedData = filtered.slice((page - 1) * limit, page * limit);

    const response = NextResponse.json({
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
    response.headers.set("ETag", etag);
    response.headers.set("Cache-Control", "public, max-age=120, s-maxage=1800, stale-while-revalidate=86400");
    return response;
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Failed to fetch startups";
    console.error("[Startup Radar API Error]:", errorMessage);

    return NextResponse.json(
      { success: false, error: errorMessage, data: [] },
      { status: 500 }
    );
  }
}
