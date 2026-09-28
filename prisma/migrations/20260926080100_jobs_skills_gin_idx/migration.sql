-- jobs.skills is a text[] column queried exclusively with containment
-- ("hasSome") — verified repo-wide: every consumer uses
-- skills: { hasSome: [...] } (portal-jobs route, queryUserJobs, etc.).
-- A btree on an array column cannot serve ANY of those queries (it only
-- supports whole-array equality), so the existing 11.0 MB btree is dead
-- weight while every skills filter degrades to a sequential scan.
--
-- Swap to GIN, which natively supports @> (array containment = hasSome).
-- Result: smaller index (arrays with few elements), and the skills filter
-- actually becomes index-backed.
--
-- CONCURRENTLY on both steps: no write-blocking lock, safe in prod hours.
-- These statements cannot run inside a transaction — keep them standalone.

DROP INDEX CONCURRENTLY IF EXISTS "jobs_skills_idx";
CREATE INDEX CONCURRENTLY IF NOT EXISTS "jobs_skills_gin_idx" ON "jobs" USING GIN ("skills");
