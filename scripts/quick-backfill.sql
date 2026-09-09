-- Batch backfill normalizedCompany on all jobs
UPDATE jobs SET "normalizedCompany" = LOWER(TRIM(company)) WHERE "normalizedCompany" IS NULL;

-- Batch backfill activeJobCount on all startups using a subquery
UPDATE startups s
SET "activeJobCount" = (
  SELECT COUNT(*)::int
  FROM jobs j
  WHERE j."normalizedCompany" = LOWER(TRIM(s.name))
    AND j."isActive" = true
);

-- Verify
SELECT 'jobs_normalized' as metric, COUNT(*) as count FROM jobs WHERE "normalizedCompany" IS NOT NULL
UNION ALL
SELECT 'startups_backfilled', COUNT(*) FROM startups WHERE "activeJobCount" > 0
UNION ALL
SELECT 'total_startups', COUNT(*) FROM startups
UNION ALL
SELECT 'total_active_jobs', COUNT(*) FROM jobs WHERE "isActive" = true;
