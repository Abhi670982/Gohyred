-- Startup Radar — Phase 2: Schema & Lifecycle Foundation
--
-- Establishes the independent startup discovery, website validation,
-- data-quality, review, and soft-deletion lifecycle columns on the startups table.
--
-- Invariants preserved:
--   1. Physical coordinates remain governed exclusively by startup_locations (isRadarEligible).
--   2. Existing records remain 100% valid with safe defaults (isDeleted=false, isSuspicious=false).
--   3. No bulk data rewrite or external calls are executed.

-- AlterEnum
ALTER TYPE "StartupDataSource" ADD VALUE 'discovery';

-- AlterTable
ALTER TABLE "startups"
  ADD COLUMN "discoveredViaUrl" TEXT,
  ADD COLUMN "externalSourceId" TEXT,
  ADD COLUMN "discoveryBatchId" TEXT,
  ADD COLUMN "discoveryConfidence" DOUBLE PRECISION,
  ADD COLUMN "isWebsiteReachable" BOOLEAN,
  ADD COLUMN "websiteHttpCode" INTEGER,
  ADD COLUMN "websiteTlsValid" BOOLEAN,
  ADD COLUMN "websiteCheckedAt" TIMESTAMP(3),
  ADD COLUMN "isSuspiciousWebsite" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "isSuspiciousLocation" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "needsReviewReason" TEXT,
  ADD COLUMN "reviewedByAdminId" TEXT,
  ADD COLUMN "reviewedByAdminEmail" TEXT,
  ADD COLUMN "reviewedAt" TIMESTAMP(3),
  ADD COLUMN "lastVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "lastHealthCheckedAt" TIMESTAMP(3),
  ADD COLUMN "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "deletedBy" TEXT,
  ADD COLUMN "rejectionReason" TEXT;

-- CreateIndex
CREATE INDEX "startups_isDeleted_createdAt_desc_idx" ON "startups"("isDeleted", "createdAt" DESC);
CREATE INDEX "startups_isSuspiciousWebsite_isDeleted_idx" ON "startups"("isSuspiciousWebsite", "isDeleted");
CREATE INDEX "startups_isSuspiciousLocation_isDeleted_idx" ON "startups"("isSuspiciousLocation", "isDeleted");
CREATE INDEX "startups_discoveryBatchId_idx" ON "startups"("discoveryBatchId");
