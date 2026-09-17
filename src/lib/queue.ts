import { Queue } from "bullmq";
import { JobSourceCategory } from "@prisma/client";
import { crawlPortalJobs } from "./portal-fetcher/crawler";
import { runSourceSync } from "./pipeline";
import { runCompanyCareersCrawler } from "./company-crawler/service";
import { classifySourceCategory } from "./source-category";
import { getRedisClient } from "./redis";

// Re-exported for legacy importers (scripts/tests). Cache layers should import
// from "./redis" directly to keep the heavy crawler graph out of their bundles.
export { getRedisClient };

let crawlQueue: Queue | null = null;

export const CRAWL_QUEUE_NAME = "background-crawl-queue";
const devActiveLocks = new Set<string>();
const inFlightEnqueues = new Set<string>();

export function getCrawlQueue(): Queue | null {
  const redis = getRedisClient();
  if (redis && !crawlQueue) {
    crawlQueue = new Queue(CRAWL_QUEUE_NAME, { connection: redis as any });
  }
  return crawlQueue;
}

export interface EnqueueCrawlParams {
  category: JobSourceCategory;
  provider: string;
  keyword: string;
  location?: string;
  userId?: string;
  /**
   * Optional pre-created CrawlerRun id for admin-triggered Company Careers
   * runs. The worker re-uses that run row for telemetry instead of creating a
   * scheduled run.
   */
  crawlerRunId?: string;
  /**
   * Labels the resulting CrawlerRun (used to isolate careers runs from the
   * portal crawler-stats monitoring). See company-crawler/constants.ts.
   */
  triggeredBy?: string;
  /**
   * When set, overrides the deterministic job id. Admin Company Careers runs
   * use a run-specific id so they are NOT deduplicated against the 8-hour
   * scheduled job (the distributed lock serializes execution instead).
   */
  jobIdOverride?: string;
}

/**
 * Normalizes query & location strings for deterministic BullMQ-safe job ID generation.
 * Replaces colons and special characters with hyphens to satisfy BullMQ custom ID requirements.
 */
export function normalizeCrawlKey(params: EnqueueCrawlParams): string {
  const normCategory = params.category;
  const normProvider = (params.provider || "ALL").toUpperCase().trim().replace(/[^A-Z0-9_-]/g, "_");
  const normKeyword = (params.keyword || "software engineer").toLowerCase().trim().replace(/[^a-z0-9_-]/g, "_");
  const normLocation = (params.location || "india").toLowerCase().trim().replace(/[^a-z0-9_-]/g, "_");
  
  // Safe BullMQ job ID format without colons
  return `crawl-${normCategory}-${normProvider}-${normKeyword}-${normLocation}`;
}

/**
 * Distributed BullMQ Crawl Enqueue with Deterministic Job IDs
 * Prevents 400 concurrent requests for the same query from creating 400 external crawls.
 */
export async function enqueueCrawlJob(params: EnqueueCrawlParams): Promise<{ enqueued: boolean; jobId: string }> {
  const jobId = params.jobIdOverride || normalizeCrawlKey(params);

  // In-flight concurrent request deduplication
  if (inFlightEnqueues.has(jobId)) {
    console.log(`[Queue Dedupe] In-flight enqueue request for ${jobId} deduplicated.`);
    return { enqueued: false, jobId };
  }
  inFlightEnqueues.add(jobId);

  try {
    const queue = getCrawlQueue();

    if (queue) {
      try {
        // Check existing job status in Redis for deduplication
        const existingJob = await queue.getJob(jobId);
        if (existingJob) {
          const state = await existingJob.getState();
          if (state === "waiting" || state === "active" || state === "delayed") {
            console.log(`[Queue] Crawl job ${jobId} already active in BullMQ (${state}). Deduplicated.`);
            return { enqueued: false, jobId };
          } else if (state === "completed" || state === "failed") {
            await existingJob.remove().catch((e) => {
              console.warn(`[Queue] Failed to remove previous ${state} job ${jobId}:`, e.message);
            });
          }
        }

        // BullMQ deduplicates jobs with identical jobId if waiting/active
        await queue.add(
          "crawl-task",
          {
            category: params.category,
            provider: params.provider,
            keyword: params.keyword,
            location: params.location || "India",
            userId: params.userId,
            crawlerRunId: params.crawlerRunId,
            triggeredBy: params.triggeredBy,
          },
          {
            jobId, // Deterministic safe identity without colons
            deduplication: {
              id: jobId,
            },
            attempts: 3,
            backoff: {
              type: "exponential",
              delay: 3000,
            },
            removeOnComplete: { age: 900 }, // 15 mins retention
            removeOnFail: { age: 3600 },
          }
        );
        console.log(`[Queue] Successfully enqueued distributed BullMQ job: ${jobId}`);
        return { enqueued: true, jobId };
      } catch (err: any) {
        if (err.message?.includes("Job already exists") || err.message?.includes("id already exists")) {
          console.log(`[Queue] Crawl job ${jobId} already active/waiting in queue (deduplicated).`);
          return { enqueued: false, jobId };
        }
        
        // CRITICAL: If Redis is connected but BullMQ enqueue fails, DO NOT fall back to in-process execution!
        console.error(`[Queue Error] BullMQ enqueue failed for ${jobId}: ${err.message}`);
        return { enqueued: false, jobId };
      }
    }
  } finally {
    // Release in-flight lock after brief window to allow future runs
    setTimeout(() => inFlightEnqueues.delete(jobId), 5000);
  }

  // Production Safety Policy: Never execute expensive crawls inside HTTP server process in Production!
  if (process.env.NODE_ENV === "production") {
    console.error(`[Queue Infrastructure Error] Production REDIS_URL unavailable. Cannot enqueue ${jobId}. HTTP response will serve existing database records.`);
    return { enqueued: false, jobId };
  }

  // Development Fallback Lock Check (Deduplication for offline dev without Redis)
  if (devActiveLocks.has(jobId)) {
    console.log(`[Queue Dev Dedupe] Crawl job ${jobId} already active in dev fallback queue.`);
    return { enqueued: false, jobId };
  }

  devActiveLocks.add(jobId);
  setTimeout(() => devActiveLocks.delete(jobId), 900000); // 15 mins lock

  // Explicit warning ONLY when REDIS_URL is genuinely absent in development
  console.warn(`[Queue Dev Warning] REDIS_URL not configured in environment. Running dev-only unawaited background task for ${jobId}. Start Redis & worker via 'npm run worker' for production execution.`);
  setTimeout(() => {
    executeBackgroundCrawl(params)
      .catch(e => console.error(`[Queue Dev Fallback] Crawl execution error:`, e.message))
      .finally(() => devActiveLocks.delete(jobId));
  }, 10);

  return { enqueued: true, jobId };
}

/**
 * Service function to execute background crawl task.
 * Called by BullMQ Worker in production and dev fallback when offline.
 */
export async function executeBackgroundCrawl(params: EnqueueCrawlParams): Promise<void> {
  const { category, provider, keyword, location, crawlerRunId, triggeredBy } = params;

  // Strict Payload & Provider Validation
  const classified = classifySourceCategory(provider);

  // Non-destructive test job handler
  if (provider?.toUpperCase() === "TEST" || keyword?.toLowerCase().includes("test_dedupe") || keyword?.toLowerCase().includes("test_key")) {
    console.log(`[Worker Test Handler] Isolated test job "${keyword}" executed non-destructively.`);
    return;
  }

  if (category === JobSourceCategory.COMPANY_CAREER) {
    if (classified.category === JobSourceCategory.JOB_PORTAL) {
      throw new Error(`[Worker Security Violation] Rejected attempt to run JOB_PORTAL provider "${provider}" under COMPANY_CAREER category.`);
    }
    // Scheduled 8h cron, GH Actions cron, AND the admin button all go through
    // this single service — one underlying crawl + one serialized lock. Reuses
    // a pre-created admin run when crawlerRunId is provided.
    const result = await runCompanyCareersCrawler({
      keyword,
      triggeredBy: triggeredBy || undefined,
      crawlerRunId,
    });
    console.log(
      `[Worker Sync Complete] Company Careers run ${result.runId}: status=${result.status}, rawFetched=${result.jobsFetched}, new=${result.newJobs}, updated=${result.updatedJobs}, sources ${result.successfulSources}/${result.totalSources} ok, ${result.failedSources} failed.`
    );
  } else if (category === JobSourceCategory.JOB_PORTAL) {
    if (classified.category === JobSourceCategory.COMPANY_CAREER) {
      throw new Error(`[Worker Security Violation] Rejected attempt to run COMPANY_CAREER provider "${provider}" under JOB_PORTAL category.`);
    }
    const portalSource = provider.toLowerCase();
    
    // Aggregator provider runs through pipeline aggregator adapter under JOB_PORTAL category
    if (portalSource === "aggregator") {
      await runSourceSync("aggregator", [keyword]);
    } else {
      // crawlPortalJobs now persists incrementally per source (identity-aware,
      // skip-known, checkpointed) — no separate persist pass is needed.
      const crawlResult = await crawlPortalJobs({
        portal: portalSource === "all" ? "all" : (portalSource as any),
        keywords: [keyword],
        location: location || "India",
        maxPages: 10,
        userId: params.userId,
      });

      const m = crawlResult.metrics;
      console.log(`[Worker Sync Complete] Crawled ${crawlResult.jobs.length} jobs. New: ${m.jobsInserted || 0}, Updated: ${m.jobsUpdated || 0}, Known-skipped: ${m.jobsSkippedKnown || 0}, Duplicates: ${m.duplicatesSkipped || 0}, Closed: ${m.jobsClosed || 0}.`);
    }
  } else {
    throw new Error(`[Worker Validation Error] Invalid sourceCategory "${category}". Must be COMPANY_CAREER or JOB_PORTAL.`);
  }
}
