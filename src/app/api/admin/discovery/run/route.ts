import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { runDiscoveryBatch } from "@/lib/startup-radar/discovery/engine";
import { EchaiDelhiNcrSource } from "@/lib/startup-radar/discovery/sources/echai-delhi-source";
import { DelhiNcrEcosystemSource } from "@/lib/startup-radar/discovery/sources/delhi-ncr-ecosystem-source";
import type { StartupDiscoverySource } from "@/lib/startup-radar/discovery/types";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/discovery/run
 *
 * Triggers a bounded, deduplicated startup discovery batch run.
 * Supports source selection ("echai_delhi_grid" | "delhi_ncr_ecosystem_seed"),
 * configurable limit (up to 100), and dryRun simulation mode.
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

    const limit = Math.min(100, Math.max(1, parseInt(body?.limit || "30", 10)));
    const dryRun = Boolean(body?.dryRun);
    const sourceId = body?.sourceId || "echai_delhi_grid";

    let source: StartupDiscoverySource;
    if (sourceId === "delhi_ncr_ecosystem_seed") {
      source = new DelhiNcrEcosystemSource();
    } else {
      source = new EchaiDelhiNcrSource();
    }

    const summary = await runDiscoveryBatch(source, { limit, dryRun });

    const modeText = dryRun ? "[Dry Run Simulation] " : "";
    return NextResponse.json({
      success: summary.status === "COMPLETED",
      data: summary,
      message: `${modeText}Discovery completed for ${summary.sourceName}: ${summary.totalDiscovered} discovered, ${summary.totalPromoted} ${dryRun ? "potential promotions" : "new startups created"}, ${summary.totalMatched} matched existing, ${summary.totalDuplicates} duplicate records.`,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to run startup discovery");
  }
}
