/**
 * Playwright Crawler — Orchestrator
 *
 * Coordinates all Playwright providers with full error isolation:
 * - If Naukri fails, other providers continue
 * - If all Playwright providers fail, JobSpy is unaffected
 * - Cross-provider deduplication via existing identity system
 * - Integrates with existing persistPortalJobs() pipeline
 */

import { BrowserManager } from "./core/browser-manager";
import { RateLimiter } from "./core/rate-limiter";
import type {
  PlaywrightSource,
  NormalizedJob,
  ProviderRunStats,
  PlaywrightCrawlerConfig,
  ProviderConfig,
} from "./core/types";
import { DEFAULT_CRAWLER_CONFIG } from "./core/types";
import { createProvider, getAllPlaywrightSources } from "./providers/index";
import type { BasePlaywrightProvider } from "./providers/base-provider";
import { classifyError } from "./core/retry-manager";

export interface PlaywrightCrawlOptions {
  /** Which sources to crawl. Default: all enabled providers. */
  sources?: PlaywrightSource[];
  /** Search query for job titles. */
  query?: string;
  /** Location / city / country. */
  location?: string;
  /** Country code. */
  country?: string;
  /** Max pages per provider. */
  maxPages?: number;
  /** Abort signal for graceful cancellation. */
  signal?: AbortSignal;
  /** Triggered by label for monitoring. */
  triggeredBy?: string;
}

export interface PlaywrightCrawlResult {
  /** Stats for each provider run. */
  providerStats: ProviderRunStats[];
  /** All normalized jobs from all providers (before dedup). */
  allJobs: NormalizedJob[];
  /** Jobs after cross-provider deduplication. */
  deduplicatedJobs: NormalizedJob[];
  /** Total duration of the entire crawl. */
  totalDurationMs: number;
  /** Whether the crawl was successful overall. */
  overallStatus: "success" | "partial" | "failed";
}

/**
 * Main crawl function. Fetches jobs from all enabled Playwright providers
 * with full error isolation, then deduplicates and returns results.
 *
 * Each provider runs independently — one provider's failure does NOT
 * affect any other provider.
 */
export async function crawlPlaywrightJobs(
  options: PlaywrightCrawlOptions = {}
): Promise<PlaywrightCrawlResult> {
  const config = DEFAULT_CRAWLER_CONFIG;
  const startTime = Date.now();

  const query = options.query || config.defaultQuery;
  const location = options.location || config.defaultLocation;
  const country = options.country || config.defaultCountry;
  const maxPages = options.maxPages || 3;
  const sources =
    options.sources || getAllPlaywrightSources();

  console.log("============================================================");
  console.log("=== GOHYRED PLAYWRIGHT CRAWLER ===");
  console.log(`=== Query: "${query}" | Location: "${location}" ===`);
  console.log(`=== Sources: ${sources.join(", ")} ===`);
  console.log("============================================================");

  const browserManager = new BrowserManager({
    headless: config.headless,
  });

  const rateLimiter = new RateLimiter(2000);
  const providerStats: ProviderRunStats[] = [];
  const allJobs: NormalizedJob[] = [];

  try {
    // Launch browser once, shared across all providers
    const browser = await browserManager.launch();

    // Run each provider independently with error isolation
    for (const source of sources) {
      if (options.signal?.aborted) {
        console.log(`[Crawler] Aborted before starting ${source}`);
        break;
      }

      const providerConfig = config.providers[source];
      if (!providerConfig?.enabled) {
        console.log(`[Crawler] Skipping disabled provider: ${source}`);
        continue;
      }

      const stats: ProviderRunStats = {
        source,
        startedAt: new Date(),
        completedAt: null,
        durationMs: 0,
        pagesAttempted: 0,
        pagesSucceeded: 0,
        rawJobs: 0,
        validJobs: 0,
        duplicates: 0,
        inserted: 0,
        failed: 0,
        retryCount: 0,
        errorCategory: null,
        errorMessage: null,
        status: "success",
      };

      try {
        console.log(`\n[Crawler] Starting provider: ${source}`);

        // Create isolated context per provider
        const context = await browserManager.createContext({
          locale: "en-US",
          timezoneId: country === "IN" ? "Asia/Kolkata" : "UTC",
        });

        try {
          // Rate limit before starting
          await rateLimiter.waitIfNeeded(source);

          const provider = createProvider(source) as BasePlaywrightProvider;

          // Override maxPages if specified
          const fetchParams = {
            query,
            location,
            country,
            page: 1,
            maxPages: options.maxPages || providerConfig.maxPages,
            signal: options.signal,
          };

          const result = await provider.fetchJobs(context, fetchParams);

          stats.pagesSucceeded = result.pagesFetched;
          stats.pagesAttempted = options.maxPages || providerConfig.maxPages;
          stats.rawJobs = result.jobs.length;

          // Filter valid jobs (must have title and company)
          const validJobs = result.jobs.filter(
            (j) => j.title?.trim() && j.company?.trim()
          );
          stats.validJobs = validJobs.length;

          allJobs.push(...validJobs);

          console.log(
            `[Crawler] ${source}: ${validJobs.length} valid jobs from ${result.pagesFetched} pages`
          );
        } finally {
          await browserManager.closeContext(context);
        }

        stats.completedAt = new Date();
        stats.durationMs =
          stats.completedAt.getTime() - stats.startedAt.getTime();
        stats.status = "success";
      } catch (err: any) {
        const { category } = classifyError(err);
        stats.errorCategory = category;
        stats.errorMessage = err.message;
        stats.completedAt = new Date();
        stats.durationMs =
          stats.completedAt.getTime() - stats.startedAt.getTime();
        stats.status = "failed";
        stats.failed++;

        console.error(
          `[Crawler] Provider ${source} failed (${category}): ${err.message}`
        );
        console.error(
          `[Crawler] Continuing with remaining providers...`
        );
      }

      providerStats.push(stats);
    }

    // Cross-provider in-memory deduplication using fingerprint
    const deduplicatedJobs = deduplicateJobs(allJobs);

    const totalDurationMs = Date.now() - startTime;
    const successfulProviders = providerStats.filter(
      (s) => s.status === "success"
    ).length;
    const overallStatus =
      successfulProviders === 0
        ? "failed"
        : successfulProviders === sources.length
          ? "success"
          : "partial";

    console.log("\n============================================================");
    console.log("=== PLAYWRIGHT CRAWL SUMMARY ===");
    console.log(`Total duration: ${totalDurationMs}ms`);
    console.log(`Overall status: ${overallStatus}`);
    console.log(`Total raw jobs: ${allJobs.length}`);
    console.log(`After dedup: ${deduplicatedJobs.length}`);
    for (const stats of providerStats) {
      console.log(
        `  ${stats.source}: ${stats.status} | raw=${stats.rawJobs} valid=${stats.validJobs} pages=${stats.pagesSucceeded} | ${stats.durationMs}ms`
      );
      if (stats.errorMessage) {
        console.log(`    Error: ${stats.errorMessage}`);
      }
    }
    console.log("============================================================");

    return {
      providerStats,
      allJobs,
      deduplicatedJobs,
      totalDurationMs,
      overallStatus,
    };
  } finally {
    await browserManager.shutdown();
  }
}

/**
 * In-memory deduplication of Playwright jobs using normalized title + company + location.
 * This is a lightweight pre-check; the DB-level dedup via persistPortalJobs() handles
 * cross-system dedup with JobSpy.
 */
function deduplicateJobs(jobs: NormalizedJob[]): NormalizedJob[] {
  const seen = new Set<string>();
  const result: NormalizedJob[] = [];

  for (const job of jobs) {
    const key = [
      (job.title || "").toLowerCase().trim(),
      (job.company || "").toLowerCase().trim(),
      (job.location || "").toLowerCase().trim(),
    ].join("|");

    if (seen.has(key)) continue;
    seen.add(key);
    result.push(job);
  }

  const removed = jobs.length - result.length;
  if (removed > 0) {
    console.log(
      `[Dedup] Removed ${removed} duplicate jobs from Playwright results`
    );
  }

  return result;
}
