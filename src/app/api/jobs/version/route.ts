import { NextResponse } from "next/server";
import { getJobsVersion, getSourceVersion } from "@/lib/jobs-cache";

export const dynamic = "force-dynamic";

/**
 * GET /api/jobs/version
 *
 * Dataset-version probe for client-side cache freshness checks. Returns ONLY
 * the two version strings — no rows, no auth, no DB work. This replaces the
 * previous probes that fetched full page-1 listings (jobs included, ~2-40 KB)
 * just to read the `X-Jobs-Version` / `X-Jobs-Source-Version` headers.
 *
 * Semantics match the version headers emitted by /api/jobs and
 * /api/portal-jobs:
 *   - `version`       → global `jobs:version` (bumped once per crawl that
 *                       mutates the jobs dataset)
 *   - `sourceVersion` → per-source version; `source` param selects
 *                       `careers`, `portals`, or `all` (default `all`).
 *                       Mirrors the requestedCategory mapping in /api/jobs.
 *
 * Cacheability: deliberately `no-store` — clients poll this to DECIDE whether
 * their cached payload is stale, so caching the answer would defeat it.
 * Response is ~60 bytes.
 *
 * NOTE: with the version micro-cache in jobs-cache.ts these reads are at most
 * one Redis round trip; on a warm in-process cache the handler is
 * sub-millisecond.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const sourceParam = (searchParams.get("source") || "").toLowerCase().trim();
  const sourceKey =
    sourceParam === "careers" || sourceParam === "company_career"
      ? "careers"
      : sourceParam === "portals" ||
          sourceParam === "job_portal" ||
          sourceParam === "portal"
        ? "portals"
        : "all";

  const [version, sourceVersion] = await Promise.all([
    getJobsVersion(),
    getSourceVersion(sourceKey),
  ]);

  return NextResponse.json(
    { version, sourceVersion, source: sourceKey },
    {
      headers: {
        "Cache-Control": "no-store",
        "X-Jobs-Version": version,
        "X-Jobs-Source-Version": sourceVersion,
      },
    }
  );
}
