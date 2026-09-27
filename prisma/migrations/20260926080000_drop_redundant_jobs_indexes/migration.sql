-- Storage bloat remediation: drop VERIFIED redundant jobs/startups indexes.
-- Evidence base: read-only forensic audit (2026-09-26) + catalog pre-flight
-- (scratch/index-cleanup-preflight.mjs).
--
-- Dropped ONLY after verifying that each index:
--   1. backs NO unique/FK/check constraint (pg_constraint.conindid probe: 0 rows), and
--   2. is a strict prefix-duplicate of another index (pg_index.indkey prefix
--      match with identical expressions/predicate), or has zero scans ever.
--
-- DROP INDEX CONCURRENTLY: no write-blocking lock; safe to run in prod hours.
-- CONCURRENTLY cannot run inside a transaction — keep statements standalone.

-- 1) Exact 1-column prefix of jobs_normalizedCompany_isActive_idx
--    (catalog-verified prefix duplicate; 1.0 MB; 1,332 scans, all replaceable)
DROP INDEX CONCURRENTLY IF EXISTS "jobs_normalizedCompany_idx";

-- 2) Zero scans since statistics began; matchedSkill has no query consumer
--    (repo-wide search) and is no longer written on crawler refreshes.
DROP INDEX CONCURRENTLY IF EXISTS "jobs_matchedSkill_postedAtDate_idx";

-- 3) 10 scans in 22 days; covered by jobs_title_company_idx (title prefix).
DROP INDEX CONCURRENTLY IF EXISTS "jobs_title_idx";

-- 4) startups_slug_idx duplicates the UNIQUE constraint index startups_slug_key
--    (identical column, same table). The unique index cannot be removed; this
--    clone can. Slug lookups keep full unique-index support.
DROP INDEX CONCURRENTLY IF EXISTS "startups_slug_idx";
