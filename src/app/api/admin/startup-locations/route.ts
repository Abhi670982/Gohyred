import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { listAdminStartupLocations } from "@/lib/startup-radar/admin-location-review";
import {
  STARTUP_RADAR_CATEGORIES,
  type StartupRadarCategory,
} from "@/lib/startup-radar/classification";
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  MIN_SEARCH_LENGTH,
} from "@/lib/startup-radar/admin-location-validation";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/startup-locations
 *
 * Admin-only: Centralized Startup Radar management console API.
 *
 * Supports server-side category filtering, keyset cursor pagination, debounced
 * multi-field search, and real-time category counts across all 7 tabs:
 * 1. ALL
 * 2. VERIFIED
 * 3. UNVERIFIED
 * 4. UNVERIFIED_WEBSITE
 * 5. MISSING_ADDRESS
 * 6. SUSPICIOUS
 * 7. HISTORY
 *
 * Query params:
 *   category  — ALL | VERIFIED | UNVERIFIED | UNVERIFIED_WEBSITE | MISSING_ADDRESS | SUSPICIOUS | HISTORY (default ALL)
 *   cursor    — opaque base64url cursor for keyset pagination
 *   pageSize  — 1..100 (default 20)
 *   q         — company name / domain / website / city search
 */
export async function GET(req: NextRequest) {
  try {
    const { admin, errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const cursor = searchParams.get("cursor");
    const pageSizeRaw = parseInt(searchParams.get("pageSize") || String(DEFAULT_PAGE_SIZE), 10);
    const pageSize = Number.isFinite(pageSizeRaw) ? pageSizeRaw : DEFAULT_PAGE_SIZE;
    const search = (searchParams.get("q") || "").trim();

    const rawCategory = (searchParams.get("category") || "ALL").trim().toUpperCase();
    const category: StartupRadarCategory = STARTUP_RADAR_CATEGORIES.includes(rawCategory as any)
      ? (rawCategory as StartupRadarCategory)
      : "ALL";

    const page = await listAdminStartupLocations({
      category,
      cursor,
      pageSize,
      search: search.length >= MIN_SEARCH_LENGTH ? search : null,
    });

    return NextResponse.json({
      success: true,
      data: {
        items: page.items,
        nextCursor: page.nextCursor,
        total: page.total,
        categoryCounts: page.categoryCounts,
        hiringDataQuality: page.hiringDataQuality,
        pageSize: Math.min(MAX_PAGE_SIZE, Math.max(1, pageSize)),
      },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load startup locations");
  }
}
