import { prisma } from "./prisma";
import { JobSourceCategory } from "@prisma/client";
import crypto from "crypto";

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
 * Starts a new CrawlRun & CrawlerRun record and cleans up any previous stale RUNNING records.
 */
export async function startCrawlRun(params: {
  category?: JobSourceCategory;
  provider?: string;
  companiesTargeted?: number;
  triggeredBy?: "SCHEDULER" | "MANUAL_ADMIN" | "MANUAL_CLI";
}): Promise<string | null> {
  try {
    const category = params.category || JobSourceCategory.COMPANY_CAREER;
    const provider = params.provider || "CAREERS";
    const companiesTargeted = params.companiesTargeted || 0;
    const triggeredBy = params.triggeredBy || "SCHEDULER";
    const sourceCategoryStr = category === JobSourceCategory.COMPANY_CAREER ? "COMPANY_CAREER" : "JOB_PORTAL";
    const sourceName = provider.toLowerCase();

    // Cleanup stale RUNNING records (> 1 hour old)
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

    await prisma.crawlerRun.updateMany({
      where: {
        sourceCategory: sourceCategoryStr,
        status: "RUNNING",
        startedAt: { lt: staleCutoff },
      },
      data: {
        status: "FAILED",
        finishedAt: new Date(),
        errorCount: 1,
      },
    });

    const runId = crypto.randomUUID();
    const startedAt = new Date();

    // Create parallel CrawlRun and CrawlerRun + CrawlerSourceRun records
    await Promise.all([
      prisma.crawlRun.create({
        data: {
          id: runId,
          category,
          provider,
          status: "RUNNING",
          startedAt,
          companiesTargeted,
        },
      }),
      prisma.crawlerRun.create({
        data: {
          id: runId,
          sourceCategory: sourceCategoryStr,
          status: "RUNNING",
          triggeredBy,
          startedAt,
          totalSources: 1,
          successfulSources: 0,
          failedSources: 0,
          sourceRuns: {
            create: {
              source: sourceName,
              provider: provider,
              status: "RUNNING",
              startedAt,
            },
          },
        },
      }),
    ]);

    return runId;
  } catch (err: any) {
    console.warn(`[CrawlLogger] Failed to start CrawlRun record: ${err.message}`);
    return null;
  }
}

/**
 * Marks a CrawlRun & CrawlerRun record as SUCCESS with summary metrics.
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

    const fetched = metrics.fetched ?? 0;
    const normalized = metrics.normalized ?? metrics.fetched ?? 0;
    const inserted = metrics.inserted ?? 0;
    const updated = metrics.updated ?? 0;
    const deduplicated = metrics.deduplicated ?? 0;
    const rejected = metrics.rejected ?? 0;
    const failed = metrics.failed ?? 0;

    await Promise.all([
      prisma.crawlRun.update({
        where: { id: crawlRunId },
        data: {
          status: "SUCCESS",
          completedAt,
          durationMs,
          companiesTargeted: metrics.companiesTargeted ?? run.companiesTargeted,
          companiesProcessed: metrics.companiesProcessed ?? metrics.companiesTargeted ?? run.companiesTargeted,
          jobsFetched: fetched,
          jobsNormalized: normalized,
          jobsInserted: inserted,
          jobsUpdated: updated,
          jobsDeduplicated: deduplicated,
          jobsRejected: rejected,
          jobsFailed: failed,
        },
      }),
      prisma.crawlerRun.update({
        where: { id: crawlRunId },
        data: {
          status: failed > 0 && inserted === 0 && updated === 0 ? "FAILED" : "SUCCESS",
          finishedAt: completedAt,
          durationMs,
          successfulSources: failed > 0 ? 0 : 1,
          failedSources: failed > 0 ? 1 : 0,
          jobsFetched: fetched,
          newJobs: inserted,
          updatedJobs: updated,
          duplicateJobs: deduplicated,
          rejectedJobs: rejected,
          errorCount: failed,
        },
      }),
      prisma.crawlerSourceRun.updateMany({
        where: { crawlerRunId: crawlRunId },
        data: {
          status: failed > 0 && inserted === 0 && updated === 0 ? "FAILED" : "SUCCESS",
          finishedAt: completedAt,
          durationMs,
          rawJobs: fetched,
          validJobs: normalized,
          newJobs: inserted,
          updatedJobs: updated,
          duplicateJobs: deduplicated,
          rejectedJobs: rejected,
          failedJobs: failed,
        },
      }),
      prisma.settings.upsert({
        where: { settingsId: "global" },
        create: { settingsId: "global", lastCrawlAt: completedAt },
        update: { lastCrawlAt: completedAt },
      }),
    ]);
  } catch (err: any) {
    console.warn(`[CrawlLogger] Failed to update CrawlRun success status: ${err.message}`);
  }
}

/**
 * Marks a CrawlRun & CrawlerRun record as FAILED with error details.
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
    const errText = errorMessage || "Crawl execution failed";

    await Promise.all([
      prisma.crawlRun.update({
        where: { id: crawlRunId },
        data: {
          status: "FAILED",
          completedAt,
          durationMs,
          errorMessage: errText,
        },
      }),
      prisma.crawlerRun.update({
        where: { id: crawlRunId },
        data: {
          status: "FAILED",
          finishedAt: completedAt,
          durationMs,
          failedSources: 1,
          successfulSources: 0,
          errorCount: 1,
        },
      }),
      prisma.crawlerSourceRun.updateMany({
        where: { crawlerRunId: crawlRunId },
        data: {
          status: "FAILED",
          finishedAt: completedAt,
          durationMs,
          errorMessage: errText,
        },
      }),
    ]);
  } catch (err: any) {
    console.warn(`[CrawlLogger] Failed to update CrawlRun failure status: ${err.message}`);
  }
}

