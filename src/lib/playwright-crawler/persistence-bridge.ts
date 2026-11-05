/**
 * Playwright Crawler — Persistence Bridge
 *
 * Converts Playwright NormalizedJob objects to the format expected by the
 * existing persistPortalJobs() pipeline, which handles:
 *   - Normalization (title, company, location)
 *   - Validation (required fields)
 *   - Cross-provider deduplication (fingerprint + sourceJobKey + canonicalUrlKey)
 *   - Expiry (markExpiredJobsInactive)
 *   - Database insertion with conflict handling
 *
 * This ensures Playwright jobs flow through the EXACT same pipeline as
 * JobSpy and portal-fetcher jobs, guaranteeing:
 *   - No duplicates between JobSpy and Playwright
 *   - Consistent job lifecycle (expiry, status)
 *   - Proper identity resolution
 */

import type { NormalizedJob, PlaywrightSource } from "./core/types";
import { persistPortalJobs } from "@/lib/portal-jobs-persist";
import type { PersistMetrics } from "@/lib/portal-jobs-persist";
import { parsePostedDateStrict } from "@/lib/parse-posted-date";
import { resolveApplyUrls } from "@/lib/crawler-orchestrator/apply-url";
import type { CrawlerRunFinalizer } from "@/lib/crawler-orchestrator/run-finalizer";

/**
 * Map Playwright source names to the source string used in the Job table.
 * The Job table uses a plain string for `source`, so "naukri", "foundit", etc.
 * map directly. For Glassdoor, we ensure lowercase consistency.
 */
function mapSource(rawSource: PlaywrightSource): string {
  return rawSource.toLowerCase();
}

/**
 * Convert a Playwright NormalizedJob to the format expected by persistPortalJobs().
 * The persist function expects jobs matching the PortalUnifiedJob shape (mostly).
 */
function toPersistFormat(job: NormalizedJob): any {
  // Parse relative dates ("2 days ago", "just now") into real timestamps
  // using the existing parsePostedDateStrict() from the application.
  // This is the SAME parser used by all portal-fetcher adapters.
  let parsedDate: Date | null = null;
  let postedAtISO: string | null = null;
  if (job.postedDate) {
    parsedDate = parsePostedDateStrict(job.postedDate);
    if (parsedDate) {
      postedAtISO = parsedDate.toISOString();
    }
  }

  // Apply-URL preservation: keep the provider's direct application URL when
  // present; otherwise fall back to the listing URL. Never a search page.
  const resolvedUrls = resolveApplyUrls({ sourceUrl: job.jobUrl, applyUrl: job.applyUrl });

  return {
    sourceId: job.externalJobId,
    source: mapSource(job.source),
    sourcePortal: mapSource(job.source),
    sourceUrl: resolvedUrls.sourceUrl,
    applyUrl: resolvedUrls.applyUrl,
    title: job.title,
    company: job.company,
    location: job.location,
    isRemote: job.remoteType,
    employmentType: job.employmentType,
    experienceLevel: null,
    salaryText: job.salary,
    salaryMin: null,
    salaryMax: null,
    description: job.description,
    skills: job.skills || [],
    postedDate: postedAtISO,
    postedAtISO: postedAtISO,
    isDateless: !parsedDate,
    dedupeHash: "", // Will be computed by persistPortalJobs
  };
}

/**
 * Persist Playwright-fetched jobs through the existing normalization,
 * deduplication, and database insertion pipeline.
 *
 * This is the key integration point: Playwright jobs go through the
 * EXACT same pipeline as all other jobs, ensuring:
 *   - Cross-system deduplication (JobSpy vs Playwright)
 *   - Consistent job lifecycle
 *   - No duplicate rows
 *
 * @param jobs - Normalized jobs from Playwright providers
 * @param userSkills - Optional user skills for match scoring
 * @param crawlerRunId - Optional CrawlerRun ID for monitoring
 * @param invalidateCache - When false, the bridge defers cache invalidation to
 *   the calling orchestrator (used by multi-phase runs that issue ONE aggregate
 *   bump per run, e.g. scripts/run-startup-radar-crawl.ts). Default true keeps
 *   standalone Playwright crawls self-invalidating.
 * @returns PersistMetrics with insertion statistics
 */
export async function persistPlaywrightJobs(
  jobs: NormalizedJob[],
  userSkills: string[] = [],
  crawlerRunId?: string,
  invalidateCache: boolean = true,
  finalizer?: CrawlerRunFinalizer | null
): Promise<PersistMetrics> {
  if (jobs.length === 0) {
    return {
      jobsDiscovered: 0,
      jobsInserted: 0,
      jobsUpdated: 0,
      jobsSkippedKnown: 0,
      duplicatesSkipped: 0,
      expiredJobsDeactivated: 0,
      datelessJobs: 0,
      jobsRejectedStale: 0,
    };
  }

  console.log(
    `[PlaywrightBridge] Persisting ${jobs.length} jobs through normalization pipeline...`
  );

  const persistJobs = jobs.map(toPersistFormat);

  const metrics = await persistPortalJobs(persistJobs, undefined, userSkills, crawlerRunId, finalizer);

  // Single centralized cache invalidation at the persistence boundary — only
  // when real DB mutations were committed. When the orchestrator owns a
  // run-level finalizer, cache mutation is reported there instead (one bump for
  // the whole run) rather than per pipeline.
  const persistedSources = new Set<string>();
  for (const job of jobs) {
    const s = (job.source || "").trim();
    if (s) persistedSources.add(s);
  }
  if (finalizer && (metrics.jobsInserted > 0 || metrics.jobsUpdated > 0)) {
    finalizer.markPortalMutated();
    for (const s of persistedSources) finalizer.markPortalMutated(s);
  }
  if (
    !finalizer &&
    invalidateCache &&
    (metrics.jobsInserted > 0 || metrics.jobsUpdated > 0 || metrics.expiredJobsDeactivated > 0)
  ) {
    try {
      const { invalidateJobsCacheAfterMutation } = await import("../jobs-cache");
      await invalidateJobsCacheAfterMutation({
        portals: true,
        portalSources: Array.from(persistedSources),
      });
      console.log(
        `[PlaywrightBridge] Invalidated jobs cache after persistence ` +
          `(${metrics.jobsInserted} inserted, ${metrics.jobsUpdated} updated)`
      );
    } catch (invErr: any) {
      console.warn(`[PlaywrightBridge] Cache invalidation failed:`, invErr?.message);
    }
  }

  console.log(
    `[PlaywrightBridge] Persistence complete: ` +
      `inserted=${metrics.jobsInserted}, updated=${metrics.jobsUpdated}, ` +
      `duplicates=${metrics.duplicatesSkipped}, skippedKnown=${metrics.jobsSkippedKnown}, ` +
      `expired=${metrics.expiredJobsDeactivated}, dateless=${metrics.datelessJobs}`
  );

  return metrics;
}
