-- Additive migration: CareerBoards registry for the ATS/source-driven
-- Company Careers crawler V2. Purely additive (CREATE TABLE + indexes).
-- Neither the legacy company-driven crawler nor any existing table is touched.

CREATE TABLE "career_boards" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "boardUrl" TEXT,
    "companyName" TEXT,
    "companyDomain" TEXT,
    "discoveryMethod" TEXT NOT NULL DEFAULT 'MANUAL',
    "providerMeta" JSONB,
    "firstDiscoveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastDiscoveredAt" TIMESTAMP(3),
    "lastAttemptedAt" TIMESTAMP(3),
    "lastSuccessfulCrawlAt" TIMESTAMP(3),
    "lastJobCount" INTEGER NOT NULL DEFAULT 0,
    "lastContentSignal" TEXT,
    "nextEligibleCrawlAt" TIMESTAMP(3),
    "lastCrawlStatus" TEXT NOT NULL DEFAULT 'NEVER_RUN',
    "lastError" TEXT,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "career_boards_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "career_boards_provider_boardId_key" ON "career_boards"("provider", "boardId");
CREATE INDEX "career_boards_provider_nextEligibleCrawlAt_idx" ON "career_boards"("provider", "nextEligibleCrawlAt");
CREATE INDEX "career_boards_isEnabled_nextEligibleCrawlAt_idx" ON "career_boards"("isEnabled", "nextEligibleCrawlAt");
CREATE INDEX "career_boards_isEnabled_lastSuccessfulCrawlAt_idx" ON "career_boards"("isEnabled", "lastSuccessfulCrawlAt");