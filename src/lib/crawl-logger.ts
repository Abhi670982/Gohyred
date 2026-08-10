import { prisma } from "./prisma";
import { JobSourceCategory } from "@prisma/client";

export interface CrawlMetrics {
  companiesTargeted?: number;
  companiesProcessed?: number;
  fetched?: number;
  normalized?: number;
  inserted?: number;
  updated?: number;
  deduplicated?: number;
  rejected?: number;
  failed?: number;
}

/**
 * Starts a new CrawlRun record and cleans up any previous stale RUNNING records.
 */
export async function startCrawlRun(params: {
  category?: JobSourceCategory;
  provider?: string;
  companiesTargeted?: number;
}): Promise<string | null> {
  try {
    const category = params.category || JobSourceCategory.COMPANY_CAREER;
    const provider = params.provider || "CAREERS";
    const companiesTargeted = params.companiesTargeted || 0;

    // Cleanup stale RUNNING records (> 1 hour old or prior to start)
    const staleCutoff = new Date(Date.now() - 60 * 60 * 1000);
    await prisma.crawlRun.updateMany({
      where: {
        category,
        status: "RUNNING",
        startedAt: { lt: staleCutoff },
      },
      data: {
        status: "INTERRUPTED",
        completedAt: new Date(),
        errorMessage: "Worker process died or restarted before crawl completion",
      },
    });

    const run = await prisma.crawlRun.create({
      data: {
        category,
        provider,
        status: "RUNNING",
        startedAt: new Date(),
        companiesTargeted,
      },
    });

    return run.id;
  } catch (err: any) {
    console.warn(`[CrawlLogger] Failed to start CrawlRun record: ${err.message}`);
    return null;
  }
}

/**
 * Marks a CrawlRun record as SUCCESS with summary metrics.
 */
export async function updateCrawlRunSuccess(
  crawlRunId: string | null,
  metrics: CrawlMetrics
): Promise<void> {
  if (!crawlRunId) return;

  try {
    const run = await prisma.crawlRun.findUnique({ where: { id: crawlRunId } });
    if (!run) return;

    const completedAt = new Date();
    const durationMs = completedAt.getTime() - new Date(run.startedAt).getTime();

    await prisma.crawlRun.update({
      where: { id: crawlRunId },
      data: {
        status: "SUCCESS",
        completedAt,
        durationMs,
        companiesTargeted: metrics.companiesTargeted ?? run.companiesTargeted,
        companiesProcessed: metrics.companiesProcessed ?? metrics.companiesTargeted ?? run.companiesTargeted,
        jobsFetched: metrics.fetched ?? 0,
        jobsNormalized: metrics.normalized ?? metrics.fetched ?? 0,
        jobsInserted: metrics.inserted ?? 0,
        jobsUpdated: metrics.updated ?? 0,
        jobsDeduplicated: metrics.deduplicated ?? 0,
        jobsRejected: metrics.rejected ?? 0,
        jobsFailed: metrics.failed ?? 0,
      },
    });

    // Also update Settings lastCrawlAt
    await prisma.settings.upsert({
      where: { settingsId: "global" },
      create: { settingsId: "global", lastCrawlAt: completedAt },
      update: { lastCrawlAt: completedAt },
    });
  } catch (err: any) {
    console.warn(`[CrawlLogger] Failed to update CrawlRun success status: ${err.message}`);
  }
}

/**
 * Marks a CrawlRun record as FAILED with error details.
 */
export async function updateCrawlRunFailure(
  crawlRunId: string | null,
  errorMessage: string
): Promise<void> {
  if (!crawlRunId) return;

  try {
    const run = await prisma.crawlRun.findUnique({ where: { id: crawlRunId } });
    if (!run) return;

    const completedAt = new Date();
    const durationMs = completedAt.getTime() - new Date(run.startedAt).getTime();

    await prisma.crawlRun.update({
      where: { id: crawlRunId },
      data: {
        status: "FAILED",
        completedAt,
        durationMs,
        errorMessage: errorMessage || "Crawl execution failed",
      },
    });
  } catch (err: any) {
    console.warn(`[CrawlLogger] Failed to update CrawlRun failure status: ${err.message}`);
  }
}
