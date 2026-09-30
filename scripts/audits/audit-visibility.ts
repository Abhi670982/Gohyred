/* eslint-disable */
import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

const NOW_MS = Date.now();
const DAY = 24 * 60 * 60 * 1000;
const MAX_AGE_DAYS = 30; // job-freshness.ts MAX_JOB_AGE_DAYS
const VISIBILITY_HOURS = 168; // pipeline.ts MAX_AGE_HOURS (careers feed)
const RETENTION_DAYS = 60; // pipeline.ts 60-day DB retention soft-deactivation

async function main() {
  const stamp = new Date(NOW_MS).toISOString();
  console.log("=".repeat(80));
  console.log(`AUDIT AT: ${stamp} (UTC)`);
  console.log("=".repeat(80));

  // ── 1. Grand totals ─────────────────────────────────────────────────────────
  const totals = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE "isActive")::int AS active,
            count(*) FILTER (WHERE NOT "isActive")::int AS inactive
     FROM jobs`
  );
  const t = totals.rows[0];
  console.log("\n[1] GRAND TOTALS");
  console.log(`  total    = ${t.total}`);
  console.log(`  ACTIVE   = ${t.active}`);
  console.log(`  inactive = ${t.inactive}`);

  // ── 2. Active jobs broken down by date quality ─────────────────────────────
  const activeBreakdown = await pool.query(
    `SELECT count(*)::int AS active,
            count(*) FILTER (WHERE "postedAtDate" IS NULL)::int AS active_dateless,
            count(*) FILTER (WHERE "postedAtDate" IS NOT NULL AND "postedAtDate" >= now() - interval '${VISIBILITY_HOURS} hours')::int AS active_within_168h,
            count(*) FILTER (WHERE "postedAtDate" IS NOT NULL AND "postedAtDate" >= now() - interval '${MAX_AGE_DAYS} days')::int AS active_within_30d,
            count(*) FILTER (WHERE "postedAtDate" IS NOT NULL AND "postedAtDate" < now() - interval '${MAX_AGE_DAYS} days')::int AS active_older_than_30d,
            count(*) FILTER (WHERE "expiresAt" IS NOT NULL AND "expiresAt" <= now())::int AS active_expired_expiry,
            count(*) FILTER (WHERE "fetchedAt" < now() - interval '${MAX_AGE_DAYS} days')::int AS active_fetched_older_30d
     FROM jobs WHERE "isActive"`
  );
  const ab = activeBreakdown.rows[0];
  console.log("\n[2] ACTIVE JOBS — DATE QUALITY");
  console.log(`  active                          = ${ab.active}`);
  console.log(`  ├─ with postedAtDate            = ${ab.active - ab.active_dateless}`);
  console.log(`  │   ├─ within 168h (7d)         = ${ab.active_within_168h}`);
  console.log(`  │   ├─ within 30d (freshness)   = ${ab.active_within_30d}`);
  console.log(`  │   └─ older than 30d           = ${ab.active_older_than_30d}  ← hidden by job-freshness 30d rule`);
  console.log(`  ├─ dateless (postedAtDate NULL) = ${ab.active_dateless}`);
  console.log(`  ├─ explicitly expired           = ${ab.active_expired_expiry}`);
  console.log(`  └─ fetched older than 30d       = ${ab.active_fetched_older_30d}  ← dateless jobs hidden if stale`);

  // What job-freshness considers "query-visible active" (same SQL as getActiveJobWhereClause)
  const queryVisible = await pool.query(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" = true
       AND ("postedAtDate" IS NULL OR "postedAtDate" <= now() + interval '1 hour')
       AND (
         ("expiresAt" IS NOT NULL AND "expiresAt" > now())
         OR ("expiresAt" IS NULL AND "postedAtDate" >= now() - interval '${MAX_AGE_DAYS} days')
         OR ("expiresAt" IS NULL AND "postedAtDate" IS NULL AND "fetchedAt" >= now() - interval '${MAX_AGE_DAYS} days')
       )`
  );
  console.log(`\n  → QUERY-VISIBLE ACTIVE (getActiveJobWhereClause) = ${queryVisible.rows[0].n}`);

  // ── 3. The 168h careers feed window ────────────────────────────────────────
  const feed168 = await pool.query(
    `SELECT count(*)::int AS active_within_168h,
            count(*) FILTER (WHERE "postedAtDate" IS NULL)::int AS dateless,
            count(*) FILTER (WHERE "postedAtDate" >= now() - interval '${VISIBILITY_HOURS} hours')::int AS dated_within_168h
     FROM jobs WHERE "isActive"`
  );
  const f = feed168.rows[0];
  console.log("\n[3] 168-HOUR FEED WINDOW (careers source only is enforced in API; shown for all):");
  console.log(`  active total                          = ${f.active_within_168h}`);
  console.log(`  ├─ dated within 168h                 = ${f.dated_within_168h}`);
  console.log(`  └─ dateless (shown, sorted last)     = ${f.dateless}`);
  console.log(`  (jobs posted > 7d ago but still active are EXCLUDED from the feed by API filter)`);

  // ── 4. Inactive jobs: WHY are they inactive? ───────────────────────────────
  const inactiveWhy = await pool.query(
    `SELECT count(*) FILTER (WHERE "postedAtDate" IS NOT NULL AND "postedAtDate" < now() - interval '${MAX_AGE_DAYS} days')::int AS older_than_30d,
            count(*) FILTER (WHERE "postedAtDate" IS NULL AND "fetchedAt" < now() - interval '${MAX_AGE_DAYS} days')::int AS stale_dateless,
            count(*) FILTER (WHERE "expiresAt" IS NOT NULL AND "expiresAt" <= now())::int AS expired,
            count(*) FILTER (WHERE "postedAtDate" >= now() - interval '${MAX_AGE_DAYS} days' AND "fetchedAt" >= now() - interval '${MAX_AGE_DAYS} days' AND ("expiresAt" IS NULL OR "expiresAt" > now()))::int AS manually_closed_recent
     FROM jobs WHERE NOT "isActive"`
  );
  const iw = inactiveWhy.rows[0];
  console.log("\n[4] INACTIVE JOBS — WHY INACTIVE");
  console.log(`  inactive total            = ${t.inactive}`);
  console.log(`  ├─ posted > 30d ago       = ${iw.older_than_30d}`);
  console.log(`  ├─ stale dateless         = ${iw.stale_dateless}`);
  console.log(`  ├─ expired (expiresAt)    = ${iw.expired}`);
  console.log(`  └─ closed recently (fit active criteria) = ${iw.manually_closed_recent}`);

  // ── 5. NULL postedAtDate overall ───────────────────────────────────────────
  const nullDates = await pool.query(
    `SELECT count(*)::int AS total_null,
            count(*) FILTER (WHERE "isActive")::int AS null_active,
            count(*) FILTER (WHERE NOT "isActive")::int AS null_inactive
     FROM jobs WHERE "postedAtDate" IS NULL`
  );
  console.log("\n[5] NULL postedAtDate (dateless)");
  console.log(`  total dateless = ${nullDates.rows[0].total_null} (active: ${nullDates.rows[0].null_active}, inactive: ${nullDates.rows[0].null_inactive})`);

  // ── 6. Duplicate groups ────────────────────────────────────────────────────
  const dupFingerprint = await pool.query(
    `SELECT count(*)::int AS groups, COALESCE(sum(n) - count(*), 0)::int AS excess_rows
     FROM (SELECT fingerprint, count(*)::int AS n FROM jobs WHERE fingerprint IS NOT NULL AND "isActive" GROUP BY fingerprint HAVING count(*) > 1) s`
  );
  const dupSourceId = await pool.query(
    `SELECT count(*)::int AS groups, COALESCE(sum(n) - count(*), 0)::int AS excess_rows
     FROM (SELECT source, "sourceId", count(*)::int AS n FROM jobs WHERE "sourceId" IS NOT NULL AND "sourceId" <> '' AND "isActive" GROUP BY source, "sourceId" HAVING count(*) > 1) s`
  );
  const dupDedupeHash = await pool.query(
    `SELECT count(*)::int AS collisions FROM (SELECT "dedupeHash" FROM jobs WHERE "dedupeHash" IS NOT NULL GROUP BY "dedupeHash" HAVING count(*) > 1) s`
  );
  console.log("\n[6] DUPLICATE GROUPS (active rows)");
  console.log(`  fingerprint groups (>1 row)      = ${dupFingerprint.rows[0].groups}  (excess rows: ${dupFingerprint.rows[0].excess_rows})`);
  console.log(`  source+sourceId groups (>1 row)  = ${dupSourceId.rows[0].groups}  (excess rows: ${dupSourceId.rows[0].excess_rows})`);
  console.log(`  dedupeHash collisions            = ${dupDedupeHash.rows[0].collisions}`);
  try {
    const cols = await pool.query(`SELECT column_name FROM information_schema.columns WHERE table_name='jobs' AND column_name IN ('sourceJobKey','canonicalUrlKey')`);
    console.log(`  identity columns (sourceJobKey/canonicalUrlKey) present: ${cols.rows.length === 2 ? "YES" : "NO — migration pending"}`);
  } catch { /* ignore */ }

  // ── 7. Per-source / per-category breakdown ─────────────────────────────────
  const perSource = await pool.query(
    `SELECT COALESCE(source, '(null)') AS source,
            COALESCE("sourceCategory"::text, '(null)') AS category,
            count(*)::int AS total,
            count(*) FILTER (WHERE "isActive")::int AS active,
            count(*) FILTER (WHERE "isActive" AND "postedAtDate" IS NOT NULL AND "postedAtDate" >= now() - interval '${VISIBILITY_HOURS} hours')::int AS active_168h,
            count(*) FILTER (WHERE "isActive" AND "postedAtDate" IS NULL)::int AS active_dateless
     FROM jobs GROUP BY 1, 2 ORDER BY count(*) DESC`
  );
  console.log("\n[7] PER SOURCE / CATEGORY");
  console.table(perSource.rows);

  // ── 8. fetch-date distribution of active jobs (crawl recency) ──────────────
  const fetchedDist = await pool.query(
    `SELECT CASE
              WHEN "fetchedAt" >= now() - interval '7 days' THEN '0-7d ago'
              WHEN "fetchedAt" >= now() - interval '30 days' THEN '8-30d ago'
              WHEN "fetchedAt" >= now() - interval '60 days' THEN '31-60d ago'
              ELSE '>60d ago'
            END AS fetched_bucket,
            count(*)::int AS active
     FROM jobs WHERE "isActive" GROUP BY 1 ORDER BY min("fetchedAt")`
  );
  console.log("\n[8] ACTIVE JOBS BY CRAWL (fetchedAt) RECENCY");
  console.table(fetchedDist.rows);

  // ── 9. What the /api/jobs route would return (matchScore filter REMOVED) ───
  const apiVisible = await pool.query(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" = true
       AND ("postedAtDate" IS NULL OR "postedAtDate" <= now() + interval '1 hour')
       AND (
         ("expiresAt" IS NOT NULL AND "expiresAt" > now())
         OR ("expiresAt" IS NULL AND "postedAtDate" >= now() - interval '${MAX_AGE_DAYS} days')
         OR ("expiresAt" IS NULL AND "postedAtDate" IS NULL AND "fetchedAt" >= now() - interval '${MAX_AGE_DAYS} days')
       )`
  );
  console.log("\n[9] API-VISIBLE ACTIVE (after all server filters, before dedup) = " + apiVisible.rows[0].n);

  // careers fast-path count (168h window)
  const careersVisible = await pool.query(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" = true AND source = 'careers'
       AND ("postedAtDate" IS NULL OR "postedAtDate" >= now() - interval '${VISIBILITY_HOURS} hours')
       AND ("expiresAt" IS NULL OR "expiresAt" > now())`
  );
  console.log(`  careers feed visible (168h window) = ${careersVisible.rows[0].n}`);

  await pool.end();
  console.log("\nDONE (read-only, no writes)");
}

main().catch((e) => { console.error(e); process.exit(1); });
