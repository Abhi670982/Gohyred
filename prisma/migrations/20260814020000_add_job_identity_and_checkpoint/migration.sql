-- ============================================================
-- Incremental Crawler: Job Identity Columns + Crawler Checkpoints
-- ============================================================
-- Adds LEVEL-1 (sourceJobKey) and LEVEL-2 (canonicalUrlKey) identity columns
-- to the jobs table, relaxes postedAtDate to nullable (NULL = source provided
-- no reliable posting date; crawl time is NEVER stored there), and creates the
-- per-provider crawler checkpoint table used for incremental crawling.
--
-- NOTE: The partial UNIQUE indexes on (source, sourceJobKey) and
-- (canonicalUrlKey) for ACTIVE rows are intentionally NOT created here — they
-- must be added AFTER existing duplicates are cleaned up
-- (scripts/add-identity-unique-indexes.ts). Non-unique indexes are added now
-- to keep duplicate-check queries fast.

-- 1. Job identity columns
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "sourceJobKey" TEXT;
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "canonicalUrlKey" TEXT;

-- postedAtDate becomes nullable: NULL means the source provided no reliable
-- posting date. Never set to crawl time.
ALTER TABLE "jobs" ALTER COLUMN "postedAtDate" DROP NOT NULL;

-- 2. Indexes for duplicate checks + lookup
CREATE INDEX IF NOT EXISTS "jobs_source_sourceJobKey_idx" ON "jobs"("source", "sourceJobKey");
CREATE INDEX IF NOT EXISTS "jobs_canonicalUrlKey_idx" ON "jobs"("canonicalUrlKey");

-- 2b. Crawler run metrics: known/skipped (unchanged existing jobs)
ALTER TABLE "crawler_runs" ADD COLUMN IF NOT EXISTS "skippedKnownJobs" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "crawler_source_runs" ADD COLUMN IF NOT EXISTS "skippedKnownJobs" INTEGER NOT NULL DEFAULT 0;

-- 3. Per-provider crawler checkpoint / watermark table
CREATE TABLE IF NOT EXISTS "crawler_checkpoints" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "lastSuccessfulCrawlAt" TIMESTAMP(3),
    "lastAttemptedCrawlAt" TIMESTAMP(3),
    "lastRunStatus" TEXT NOT NULL DEFAULT 'NEVER_RUN',
    "lastError" TEXT,
    "lastErrorCategory" TEXT,
    "newestPostingDate" TIMESTAMP(3),
    "oldestProcessedDate" TIMESTAMP(3),
    "lastSourceIdWatermark" TEXT,
    "paginationToken" TEXT,
    "lastCrawlWindowStart" TIMESTAMP(3),
    "jobsDiscovered" INTEGER NOT NULL DEFAULT 0,
    "jobsNew" INTEGER NOT NULL DEFAULT 0,
    "jobsUpdated" INTEGER NOT NULL DEFAULT 0,
    "jobsSkippedKnown" INTEGER NOT NULL DEFAULT 0,
    "duplicatesSkipped" INTEGER NOT NULL DEFAULT 0,
    "jobsExpired" INTEGER NOT NULL DEFAULT 0,
    "jobsClosed" INTEGER NOT NULL DEFAULT 0,
    "jobsFailed" INTEGER NOT NULL DEFAULT 0,
    "detailPagesFetched" INTEGER NOT NULL DEFAULT 0,
    "detailPagesSkipped" INTEGER NOT NULL DEFAULT 0,
    "providerRequests" INTEGER NOT NULL DEFAULT 0,
    "lastRunDurationMs" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "crawler_checkpoints_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "crawler_checkpoints_source_key" ON "crawler_checkpoints"("source");
