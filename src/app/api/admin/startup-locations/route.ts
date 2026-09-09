import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { listStartupsNeedingLocation } from "@/lib/startup-radar/admin-location-review";
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  MIN_SEARCH_LENGTH,
} from "@/lib/startup-radar/admin-location-validation";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/startup-locations
 *
 * Admin-only: the "Startup Locations Needed" review queue.
 *
 * RESOURCE CONTRACT:
 *   - ONE indexed keyset page query + ONE count query per request.
 *   - ZERO external calls: no crawling, no geocoding, no search APIs, no
 *     Playwright. This endpoint is a pure DB view over existing records.
 *   - Minimal field projection — nothing beyond what the admin list renders.
 *   - Server-enforced page-size cap (never ?pageSize=10000).
 *   - Cursor pagination (createdAt DESC, id DESC) — bounded at any depth.
 *
 * Query params:
 *   cursor    — opaque base64url cursor from the previous page
 *   pageSize  — 1..50 (default 20)
 *   q         — optional company-name search (min 2 chars, indexed field)
 */
export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const cursor = searchParams.get("cursor");
    const pageSizeRaw = parseInt(searchParams.get("pageSize") || String(DEFAULT_PAGE_SIZE), 10);
    const pageSize = Number.isFinite(pageSizeRaw) ? pageSizeRaw : DEFAULT_PAGE_SIZE;
    const search = (searchParams.get("q") || "").trim();

    const page = await listStartupsNeedingLocation({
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
        pageSize: Math.min(MAX_PAGE_SIZE, Math.max(1, pageSize)),
      },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load startup location queue");
  }
}
