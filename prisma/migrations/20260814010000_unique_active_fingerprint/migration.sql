-- Enforce at the DATABASE level that no two ACTIVE jobs can ever share the same
-- canonical fingerprint. This makes it impossible for duplicate copies of a job
-- to be displayed — even a race, a future code path, or a manual insert cannot
-- create two active rows for the same job.
CREATE UNIQUE INDEX "jobs_active_fingerprint_key" ON "jobs"("fingerprint") WHERE "isActive" = true AND "fingerprint" IS NOT NULL;
