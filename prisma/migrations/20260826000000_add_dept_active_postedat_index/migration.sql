-- Composite index for Match My Skills candidate query:
--   WHERE department = $1 AND isActive = true ORDER BY postedAtDate DESC
-- This replaces the existing (department, isActive, createdAt) index for this
-- specific query pattern, enabling index-only sort without filesort.
CREATE INDEX "jobs_department_isActive_postedAtDate_idx" ON "jobs"("department", "isActive", "postedAtDate" DESC);
