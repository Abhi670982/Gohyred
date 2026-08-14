import { prisma } from "./prisma";

/**
 * Per-provider crawler checkpoint / watermark state.
 *
 * Makes crawling INCREMENTAL: each provider records where it stopped so the
 * next run can start from the newest listings and stop once it reaches jobs it
 * has already processed (or the configured crawl window), instead of blindly
 * re-fetching the same pages forever.
 */

export interface CrawlerCheckpointData {
  source: string;
  lastSuccessfulCrawlAt?: Date | null;
  lastAttemptedCrawlAt?: Date | null;
  lastRunStatus?: string | null;
  lastError?: string | null;
  lastErrorCategory?: string | null;
  newestPostingDate?: Date | null;
  oldestProcessedDate?: Date | null;
  lastSourceIdWatermark?: string | null;
  paginationToken?: string | null;
  lastCrawlWindowStart?: Date | null;
  jobsDiscovered?: number;
  jobsNew?: number;
  jobsUpdated?: number;
  jobsSkippedKnown?: number;
  duplicatesSkipped?: number;
  jobsExpired?: number;
  jobsClosed?: number;
  jobsFailed?: number;
  detailPagesFetched?: number;
  detailPagesSkipped?: number;
  providerRequests?: number;
  lastRunDurationMs?: number;
}

/** Default crawl lookback window for incremental runs (7 days of listings). */
export const DEFAULT_CRAWL_WINDOW_DAYS = 7;

/** Load the checkpoint for a provider. Returns null when never run. */
export async function getCrawlerCheckpoint(source: string): Promise<CrawlerCheckpointData | null> {
  try {
    const row = await prisma.crawlerCheckpoint.findUnique({ where: { source } });
    if (!row) return null;
    return {
      source: row.source,
      lastSuccessfulCrawlAt: row.lastSuccessfulCrawlAt,
      lastAttemptedCrawlAt: row.lastAttemptedCrawlAt,
      lastRunStatus: row.lastRunStatus,
      lastError: row.lastError,
      lastErrorCategory: row.lastErrorCategory,
      newestPostingDate: row.newestPostingDate,
      oldestProcessedDate: row.oldestProcessedDate,
      lastSourceIdWatermark: row.lastSourceIdWatermark,
      paginationToken: row.paginationToken,
      lastCrawlWindowStart: row.lastCrawlWindowStart,
      jobsDiscovered: row.jobsDiscovered,
      jobsNew: row.jobsNew,
      jobsUpdated: row.jobsUpdated,
      jobsSkippedKnown: row.jobsSkippedKnown,
      duplicatesSkipped: row.duplicatesSkipped,
      jobsExpired: row.jobsExpired,
      jobsClosed: row.jobsClosed,
      jobsFailed: row.jobsFailed,
      detailPagesFetched: row.detailPagesFetched,
      detailPagesSkipped: row.detailPagesSkipped,
      providerRequests: row.providerRequests,
      lastRunDurationMs: row.lastRunDurationMs,
    };
  } catch (err: any) {
    console.warn(`[Crawler Checkpoint] Failed to load checkpoint for ${source}:`, err.message);
    return null;
  }
}

/** Persist (upsert) the checkpoint for a provider. */
export async function saveCrawlerCheckpoint(source: string, data: CrawlerCheckpointData): Promise<void> {
  try {
    await prisma.crawlerCheckpoint.upsert({
      where: { source },
      update: {
        lastSuccessfulCrawlAt: data.lastSuccessfulCrawlAt ?? undefined,
        lastAttemptedCrawlAt: data.lastAttemptedCrawlAt ?? undefined,
        lastRunStatus: data.lastRunStatus ?? undefined,
        lastError: data.lastError ?? undefined,
        lastErrorCategory: data.lastErrorCategory ?? undefined,
        newestPostingDate: data.newestPostingDate ?? undefined,
        oldestProcessedDate: data.oldestProcessedDate ?? undefined,
        lastSourceIdWatermark: data.lastSourceIdWatermark ?? undefined,
        paginationToken: data.paginationToken ?? undefined,
        lastCrawlWindowStart: data.lastCrawlWindowStart ?? undefined,
        jobsDiscovered: data.jobsDiscovered ?? undefined,
        jobsNew: data.jobsNew ?? undefined,
        jobsUpdated: data.jobsUpdated ?? undefined,
        jobsSkippedKnown: data.jobsSkippedKnown ?? undefined,
        duplicatesSkipped: data.duplicatesSkipped ?? undefined,
        jobsExpired: data.jobsExpired ?? undefined,
        jobsClosed: data.jobsClosed ?? undefined,
        jobsFailed: data.jobsFailed ?? undefined,
        detailPagesFetched: data.detailPagesFetched ?? undefined,
        detailPagesSkipped: data.detailPagesSkipped ?? undefined,
        providerRequests: data.providerRequests ?? undefined,
        lastRunDurationMs: data.lastRunDurationMs ?? undefined,
      },
      create: {
        source,
        lastSuccessfulCrawlAt: data.lastSuccessfulCrawlAt ?? null,
        lastAttemptedCrawlAt: data.lastAttemptedCrawlAt ?? null,
        lastRunStatus: data.lastRunStatus ?? "NEVER_RUN",
        lastError: data.lastError ?? null,
        lastErrorCategory: data.lastErrorCategory ?? null,
        newestPostingDate: data.newestPostingDate ?? null,
        oldestProcessedDate: data.oldestProcessedDate ?? null,
        lastSourceIdWatermark: data.lastSourceIdWatermark ?? null,
        paginationToken: data.paginationToken ?? null,
        lastCrawlWindowStart: data.lastCrawlWindowStart ?? null,
        jobsDiscovered: data.jobsDiscovered ?? 0,
        jobsNew: data.jobsNew ?? 0,
        jobsUpdated: data.jobsUpdated ?? 0,
        jobsSkippedKnown: data.jobsSkippedKnown ?? 0,
        duplicatesSkipped: data.duplicatesSkipped ?? 0,
        jobsExpired: data.jobsExpired ?? 0,
        jobsClosed: data.jobsClosed ?? 0,
        jobsFailed: data.jobsFailed ?? 0,
        detailPagesFetched: data.detailPagesFetched ?? 0,
        detailPagesSkipped: data.detailPagesSkipped ?? 0,
        providerRequests: data.providerRequests ?? 0,
        lastRunDurationMs: data.lastRunDurationMs ?? 0,
      },
    });
  } catch (err: any) {
    console.warn(`[Crawler Checkpoint] Failed to save checkpoint for ${source}:`, err.message);
  }
}

/** Mark a run as started (attempted). */
export async function markCheckpointAttempted(source: string): Promise<void> {
  await saveCrawlerCheckpoint(source, {
    source,
    lastAttemptedCrawlAt: new Date(),
    lastRunStatus: "RUNNING",
  });
}

/**
 * Compute the incremental crawl window start for a provider.
 * Newest listings are crawled first; pagination STOPS once listings are older
 * than the window. The window is the max of (configurable lookback) and
 * (previous newest posting date) so re-runs keep discovering genuinely new jobs
 * without re-crawling the whole history.
 */
export function computeCrawlWindowStart(
  checkpoint: CrawlerCheckpointData | null,
  lookbackDays: number = DEFAULT_CRAWL_WINDOW_DAYS
): Date {
  const now = Date.now();
  const lookbackStart = now - lookbackDays * 24 * 60 * 60 * 1000;

  // Never crawl older than the lookback window
  let start = new Date(lookbackStart);

  // Incremental improvement: if the previous run saw jobs NEWER than the
  // lookback start (e.g. checkpoint's newest posting date), don't go back
  // beyond the previous run's oldest processed date — the run below that was
  // already processed.
  if (checkpoint?.oldestProcessedDate) {
    const oldest = new Date(checkpoint.oldestProcessedDate).getTime();
    if (oldest > start.getTime()) {
      start = new Date(oldest);
    }
  }

  return start;
}
