-- AlterTable: Add normalizedCompany to Job
ALTER TABLE "jobs" ADD COLUMN "normalizedCompany" TEXT;

-- AlterTable: Add activeJobCount to Startup
ALTER TABLE "startups" ADD COLUMN "activeJobCount" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex: Fast lookup by normalizedCompany
CREATE INDEX "jobs_normalizedCompany_idx" ON "jobs"("normalizedCompany");

-- CreateIndex: Compound index for active job lookups by normalizedCompany
CREATE INDEX "jobs_normalizedCompany_isActive_idx" ON "jobs"("normalizedCompany", "isActive");
