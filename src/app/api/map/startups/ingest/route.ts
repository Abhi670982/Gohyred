import { NextRequest, NextResponse } from "next/server";
import { ingestStartupsFromJobs } from "@/lib/startup-radar/startup-ingestion";

export const dynamic = "force-dynamic";

/**
 * POST /api/map/startups/ingest
 *
 * Triggers startup ingestion from existing GoHyred job data.
 * Creates new Startup records for active companies that don't
 * already have a Startup record.
 *
 * This is a safe, non-destructive operation:
 *   - Does NOT modify existing jobs
 *   - Does NOT modify existing startups
 *   - Only creates NEW startup records
 *   - Skips companies that already have a Startup
 *
 * In production, this endpoint should be protected (admin-only or cron).
 */
export async function POST(_req: NextRequest) {
  try {
    const result = await ingestStartupsFromJobs();

    return NextResponse.json({
      success: true,
      data: result,
      message: `Ingestion complete: ${result.created} created, ${result.skipped} skipped, ${result.geocoded} geocoded, ${result.errors} errors`,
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
