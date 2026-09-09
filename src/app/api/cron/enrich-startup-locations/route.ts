import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import {
  drainLocationEnrichment,
  DEFAULT_BATCH_SIZE,
  DEFAULT_CONCURRENCY,
  MAX_CONCURRENCY,
} from "@/lib/startup-radar/location-enrichment";

export const dynamic = "force-dynamic";
// Bounded background run — 40 companies at concurrency 4 finishes well within
// this window; the run is resumable (FAILED cooldown / PENDING rows continue
// on the next invocation).
export const maxDuration = 300;

function isTimingSafeMatch(input: string | null | undefined, expected: string | undefined): boolean {
  if (!expected) return true;
  if (!input) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * POST /api/cron/enrich-startup-locations?batch=40&concurrency=4&limit=0
 *
 * CRON_SECRET-protected background drainer for the Startup Radar location
 * enrichment queue. Keeps job crawling 100% free of website fetches /
 * geocoding: the crawl path only registers companies (PENDING rows), this
 * endpoint drains them in bounded batches.
 *
 * Bounds: batch ≤ 200, concurrency ≤ MAX_CONCURRENCY (8), limit caps the
 * total companies per invocation (0 = drain until the queue is empty).
 * Concurrent invocations are rejected by the Redis drain lock — a second
 * trigger never double-claims enrichment work.
 */
export async function POST(req: NextRequest) {
  try {
    const secret =
      req.headers.get("x-cron-secret") ||
      req.nextUrl.searchParams.get("secret") ||
      req.headers.get("authorization")?.replace("Bearer ", "");
    const expectedSecret = process.env.CRON_SECRET;
    if (!isTimingSafeMatch(secret, expectedSecret)) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = req.nextUrl;
    const batchSize = Math.min(200, Math.max(1, parseInt(searchParams.get("batch") || String(DEFAULT_BATCH_SIZE), 10)));
    const concurrency = Math.min(
      MAX_CONCURRENCY,
      Math.max(1, parseInt(searchParams.get("concurrency") || String(DEFAULT_CONCURRENCY), 10))
    );
    const maxCompanies = Math.max(0, parseInt(searchParams.get("limit") || "0", 10));

    const stats = await drainLocationEnrichment({ batchSize, concurrency, maxCompanies });

    return NextResponse.json({
      success: true,
      data: {
        claimed: stats.claimed,
        succeeded: stats.succeeded,
        failed: stats.failed,
        locationsFound: stats.locationsFound,
        radarEligibleLocations: stats.radarEligibleLocations,
        cacheInvalidated: stats.cacheInvalidated,
        skippedReason: stats.skippedReason || null,
        durationMs: stats.durationMs,
      },
      executedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error("[Enrichment Cron] Handler failed:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to execute enrichment drain" },
      { status: 500 }
    );
  }
}

// GET support for easy testing/webhooks (same pattern as cron/cleanup).
export async function GET(req: NextRequest) {
  return POST(req);
}
