import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import {
  drainLocationEnrichment,
  dryRunAnalysis,
  enrichSingleStartup,
} from "@/lib/startup-radar/location-enrichment";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/startup-locations/enrich
 *
 * Triggers bounded automated location enrichment for startups.
 * Supports:
 * - Single startup enrichment: { startupId: "..." }
 * - Batch queue draining: { batchSize?: 20, maxCompanies?: 50, concurrency?: 4 }
 * - Dry-run analysis simulation: { dryRun: true, limit?: 20 }
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    let body: any = {};
    try {
      body = await req.json();
    } catch {}

    // Case 1: Single startup targeted enrichment
    if (body?.startupId && typeof body.startupId === "string") {
      const result = await enrichSingleStartup(body.startupId);
      return NextResponse.json({
        success: result.status === "success",
        data: result,
        message:
          result.status === "success"
            ? `Location enrichment completed: ${result.locationsFound} locations found (${result.radarEligible} Radar-eligible).`
            : "No verified physical address could be discovered automatically.",
      });
    }

    // Case 2: Dry Run simulation mode
    if (body?.dryRun) {
      const limit = Math.min(50, Math.max(1, parseInt(body?.limit || "20", 10)));
      const rows = await dryRunAnalysis(limit);
      return NextResponse.json({
        success: true,
        data: {
          dryRun: true,
          analyzed: rows.length,
          rows,
        },
        message: `Dry-run analysis completed for ${rows.length} pending startups.`,
      });
    }

    // Case 3: Bounded batch queue drain
    const batchSize = Math.min(50, Math.max(1, parseInt(body?.batchSize || "20", 10)));
    const maxCompanies = Math.min(100, Math.max(0, parseInt(body?.maxCompanies || "50", 10)));
    const concurrency = Math.min(6, Math.max(1, parseInt(body?.concurrency || "4", 10)));

    const stats = await drainLocationEnrichment({
      batchSize,
      maxCompanies,
      concurrency,
    });

    return NextResponse.json({
      success: stats.claimed > 0 || !stats.skippedReason,
      data: stats,
      message: stats.skippedReason
        ? `Enrichment skipped: ${stats.skippedReason}`
        : `Enrichment finished in ${stats.durationMs}ms: ${stats.claimed} claimed, ${stats.succeeded} succeeded, ${stats.radarEligibleLocations} Radar-eligible locations added.`,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to execute location enrichment");
  }
}
