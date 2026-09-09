import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { ingestStartupsFromJobs } from "@/lib/startup-radar/startup-ingestion";

export const dynamic = "force-dynamic";

/**
 * POST /api/map/startups/ingest
 *
 * Admin-only: Triggers startup ingestion from existing GoHyred job data.
 * Safe, non-destructive: does NOT modify existing jobs or startups.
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

    // ingestStartupsFromJobs invalidates the Startup Radar cache on success.
    const result = await ingestStartupsFromJobs();

    return NextResponse.json({
      success: true,
      data: result,
      message: `Ingestion complete: ${result.created} created, ${result.skipped} skipped, ${result.enrichmentQueued} queued for location enrichment, ${result.errors} errors`,
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Ingestion failed";
    console.error("[Startup Ingestion API Error]:", errorMessage);

    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    );
  }
}
