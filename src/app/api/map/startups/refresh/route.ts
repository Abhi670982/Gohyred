import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { refreshAllActiveJobCounts } from "@/lib/startup-radar/startup-ingestion";
import { invalidateStartupRadarCache } from "@/lib/startup-radar/cache";

export const dynamic = "force-dynamic";

/**
 * POST /api/map/startups/refresh
 *
 * Admin-only: Refreshes activeJobCount for all startups and rebuilds cache.
 * Use after bulk job ingestion or when job counts are stale.
 */
export async function POST(_req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 403 }
      );
    }

    const startTime = Date.now();
    const result = await refreshAllActiveJobCounts();
    await invalidateStartupRadarCache();
    const elapsed = Date.now() - startTime;

    return NextResponse.json({
      success: true,
      data: result,
      message: `Refresh complete: ${result.updated} startups updated in ${elapsed}ms. Cache invalidated.`,
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Refresh failed";
    console.error("[Startup Refresh API Error]:", errorMessage);
    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    );
  }
}
