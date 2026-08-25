-- Add department classification column to jobs and profiles
-- Department is a plain TEXT field (not enum) for extensibility
-- Nullable: existing rows get NULL until backfilled

-- Jobs table: add department column
ALTER TABLE "jobs" ADD COLUMN "department" TEXT;

-- Composite index for the primary query pattern:
--   WHERE department = $1 AND isActive = true ORDER BY createdAt DESC
-- This is the pattern used by the daily email notifier and job matching.
CREATE INDEX "jobs_department_isActive_createdAt_idx" ON "jobs"("department", "isActive", "createdAt" DESC);

-- Profiles table: add department column
ALTER TABLE "profiles" ADD COLUMN "department" TEXT;
