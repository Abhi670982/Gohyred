-- ─────────────────────────────────────────────────────────────────────────────
-- Search performance indexes (db/api efficiency audit, item 8)
--
-- WHY: The /api/jobs text-search path filters with ILIKE '%token%' and
-- word-boundary regex (~*) predicates on title, skills (text cast) and
-- company. Plain btree indexes cannot serve leading-wildcard ILIKE, so
-- PostgreSQL previously seq-scanned the jobs table on every cache-miss page.
-- These trigram GIN indexes let the planner serve those exact predicates by
-- index scan, cutting CPU cost for the hottest user-facing query.
--
-- SCOPE (only 3 columns, per audit rule: don't index everything):
--   title     — primary search field, highest scoring weight
--   skills    — searched via ::text ILIKE / ~* today
--   company   — long-token candidate predicate
-- description is deliberately NOT indexed: description hits score 1/60 and
-- never pass the candidate filter alone, so an index there is pure write cost.
--
-- WRITE AMPLIFICATION: 3 GIN indexes add crawl-insert/update cost. The crawler
-- writes are already bounded/incremental (content-hash unchanged detection
-- skips rewrites of unchanged jobs), so the extra cost is accepted for a hot
-- read path. If crawl throughput regresses, drop the company index first —
-- company matches are the weakest candidate signal (weight 2).
--
-- DEPLOYMENT (manual, one at a time, CONCURRENTLY = no table lock):
--   psql $DATABASE_URL -f docs/search-indexes.sql
-- Each statement must run OUTSIDE a transaction block for CONCURRENTLY.
-- Verify with EXPLAIN (NO ANALYZE) that the planner picks the GIN index for
-- e.g. WHERE title ILIKE '%software%'.
--
-- No application code change is required; no migration metadata needed since
-- these are additive secondary indexes. They are NOT destructive and can be
-- dropped at any time with no data impact.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX CONCURRENTLY IF NOT EXISTS jobs_title_trgm_idx
  ON "jobs" USING gin ("title" gin_trgm_ops);

CREATE INDEX CONCURRENTLY IF NOT EXISTS jobs_skills_trgm_idx
  ON "jobs" USING gin (("skills"::text) gin_trgm_ops);

CREATE INDEX CONCURRENTLY IF NOT EXISTS jobs_company_trgm_idx
  ON "jobs" USING gin ("company" gin_trgm_ops);
