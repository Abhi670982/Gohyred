-- Startup Radar — Phase 4: Independent Discovery & Candidate Models
--
-- Establishes the discovery batch tracking and discovery candidate models,
-- enabling candidate normalization, deduplication, and lifecycle tracking
-- independent from the job crawler.

-- CreateEnum
CREATE TYPE "DiscoveryCandidateStatus" AS ENUM ('DISCOVERED', 'NORMALIZED', 'MATCHED', 'UNMATCHED', 'PROMOTED', 'NEEDS_REVIEW', 'REJECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "DiscoveryBatchStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "startup_discovery_batches" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceName" TEXT NOT NULL,
    "status" "DiscoveryBatchStatus" NOT NULL DEFAULT 'PENDING',
    "totalDiscovered" INTEGER NOT NULL DEFAULT 0,
    "totalNormalized" INTEGER NOT NULL DEFAULT 0,
    "totalDuplicates" INTEGER NOT NULL DEFAULT 0,
    "totalMatched" INTEGER NOT NULL DEFAULT 0,
    "totalPromoted" INTEGER NOT NULL DEFAULT 0,
    "totalNeedsReview" INTEGER NOT NULL DEFAULT 0,
    "totalFailed" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "startup_discovery_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "startup_discovery_candidates" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "externalSourceId" TEXT,
    "rawName" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "rawWebsite" TEXT,
    "normalizedDomain" TEXT,
    "city" TEXT DEFAULT 'Delhi NCR',
    "area" TEXT,
    "sector" TEXT,
    "description" TEXT,
    "logoUrl" TEXT,
    "rawMetadata" JSONB,
    "discoveryConfidence" DOUBLE PRECISION NOT NULL DEFAULT 0.8,
    "status" "DiscoveryCandidateStatus" NOT NULL DEFAULT 'DISCOVERED',
    "dedupeStatus" TEXT,
    "matchedStartupId" TEXT,
    "needsReviewReason" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "startup_discovery_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "startup_discovery_batches_source_startedAt_desc_idx" ON "startup_discovery_batches"("source", "startedAt" DESC);
CREATE INDEX "startup_discovery_batches_status_idx" ON "startup_discovery_batches"("status");

-- CreateIndex
CREATE INDEX "startup_discovery_candidates_batchId_idx" ON "startup_discovery_candidates"("batchId");
CREATE INDEX "startup_discovery_candidates_status_idx" ON "startup_discovery_candidates"("status");
CREATE INDEX "startup_discovery_candidates_normalizedDomain_idx" ON "startup_discovery_candidates"("normalizedDomain");
CREATE INDEX "startup_discovery_candidates_normalizedName_idx" ON "startup_discovery_candidates"("normalizedName");
CREATE INDEX "startup_discovery_candidates_source_externalSourceId_idx" ON "startup_discovery_candidates"("source", "externalSourceId");

-- AddForeignKey
ALTER TABLE "startup_discovery_candidates" ADD CONSTRAINT "startup_discovery_candidates_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "startup_discovery_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "startup_discovery_candidates" ADD CONSTRAINT "startup_discovery_candidates_matchedStartupId_fkey" FOREIGN KEY ("matchedStartupId") REFERENCES "startups"("id") ON DELETE SET NULL ON UPDATE CASCADE;
