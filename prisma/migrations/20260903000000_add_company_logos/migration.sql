-- Centralized company-level logo registry.
-- One row per normalized company name; reused by Jobs Page + Startup Radar.
-- logoStatus is plain TEXT (pending | verified | failed) for extensibility,
-- matching the department column convention.

CREATE TABLE "company_logos" (
    "id" TEXT NOT NULL,
    "normalizedCompany" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "logoUrl" TEXT,
    "logoSource" TEXT,
    "logoStatus" TEXT NOT NULL DEFAULT 'pending',
    "logoFetchedAt" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_logos_pkey" PRIMARY KEY ("id")
);

-- Unique per normalized company name (the registry key)
CREATE UNIQUE INDEX "company_logos_normalizedCompany_key" ON "company_logos"("normalizedCompany");

-- Batch processing: pending/failed rows first
CREATE INDEX "company_logos_logoStatus_idx" ON "company_logos"("logoStatus");

-- Retry cooldown ordering for failed rows
CREATE INDEX "company_logos_lastAttemptAt_idx" ON "company_logos"("lastAttemptAt");