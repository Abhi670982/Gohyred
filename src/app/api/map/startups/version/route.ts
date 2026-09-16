import { NextResponse } from "next/server";
import { getPublicStartupsCacheMeta } from "@/lib/startup-radar/cache";

export const dynamic = "force-dynamic";

/**
 * GET /api/map/startups/version
 *
 * Micro-endpoint (~45 bytes) that returns the current cache timestamp and total count.
 * Allows client to verify data freshness without re-downloading the entire 123 KB dataset.
 */
export async function GET() {
  try {
    const meta = await getPublicStartupsCacheMeta();
    const response = NextResponse.json({
      success: true,
      version: meta.cachedAt,
      count: meta.count,
    });
    response.headers.set("Cache-Control", "public, max-age=60, s-maxage=60");
    return response;
  } catch {
    return NextResponse.json(
      { success: false, version: 0, count: 0 },
      { status: 200 }
    );
  }
}
