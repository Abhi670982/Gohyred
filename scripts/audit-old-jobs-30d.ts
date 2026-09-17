/**
 * READ-ONLY AUDIT — Gohyred Job inventory vs Jobs-page count reconciliation
 * and 30-day deletion eligibility. NO WRITES, NO DELETES.
 *
 * Field chosen for "job age": jobs."postedAtDate" (timestamptz).
 * Why (from schema comment + src/lib/job-freshness.ts): it is the ACTUAL
 * posting timestamp from the original source (exact or derived from relative
 * text), NULL when the source provides no reliable date. Never set to crawl
 * time — crawl metadata lives in fetchedAt. The application's freshness logic
 * (MAX_JOB_AGE_DAYS = 30 in job-freshness.ts) is defined on postedAtDate, so
 * postedAtDate is the correct "job age" field. createdAt is NOT used: it is
 * the row-insert time, not the posting date.
 *
 * Run: npx tsx --env-file=.env scripts/audit-old-jobs-30d.ts
 */
import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({
  connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
  max: 3,
});

const MAX_AGE_DAYS = 30;

async function one(sql: string, params: unknown[] = []) {
  const r = await pool.query(sql, params);
  return r.rows[0];
}

async function main() {
  const t0 = Date.now();
  console.log("=".repeat(78));
  console.log(`AUDIT (read-only) at ${new Date().toISOString()} (UTC)`);
  console.log("=".repeat(78));

  const dbNow = await one(`SELECT now()::text AS now, current_timestamp::text AS ts`);
  console.log(`DB now(): ${dbNow.now}`);

  // ── A/B. Totals + status ──────────────────────────────────────────────
  const totals = await one(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE "isActive")::int AS active,
            count(*) FILTER (WHERE NOT "isActive")::int AS inactive
     FROM jobs`
  );
  console.log(`\n[A/B] TOTAL=${totals.total}  ACTIVE=${totals.active}  INACTIVE=${totals.inactive}`);

  // ── C. By source ──────────────────────────────────────────────────────
  const bySource = await pool.query(
    `SELECT COALESCE(source, '(null)') AS source,
            COALESCE("sourceCategory"::text, '(null)') AS cat,
            count(*)::int AS total,
            count(*) FILTER (WHERE "isActive")::int AS active,
            count(*) FILTER (WHERE NOT "isActive")::int AS inactive
     FROM jobs GROUP BY 1,2 ORDER BY total DESC`
  );
  console.log("\n[C] BY SOURCE / CATEGORY");
  console.table(bySource.rows);

  // ── D. Date quality (on postedAtDate) ─────────────────────────────────
  const dq = await one(
    `SELECT
       count(*) FILTER (WHERE "postedAtDate" IS NOT NULL)::int AS valid_dated,
       count(*) FILTER (WHERE "postedAtDate" IS NULL)::int AS null_date,
       count(*) FILTER (WHERE "postedAtDate" > now() + interval '1 hour')::int AS future_gt1h,
       count(*) FILTER (WHERE "postedAtDate" <= now() + interval '1 hour' AND "postedAtDate" >= now() - interval '1 minute')::int AS suspicious_nowish,
       count(*) FILTER (WHERE "postedAtDate" < '1990-01-01'::timestamptz)::int AS suspicious_ancient
     FROM jobs`
  );
  console.log(`\n[D] postedAtDate quality: valid=${dq.valid_dated} null=${dq.null_date} future(>1h)=${dq.future_gt1h} suspicious-now=${dq.suspicious_nowish} ancient(<1990)=${dq.suspicious_ancient}`);

  // Min/max of dated rows
  const range = await one(
    `SELECT min("postedAtDate")::text AS oldest, max("postedAtDate")::text AS newest FROM jobs WHERE "postedAtDate" IS NOT NULL`
  );
  console.log(`     dated range: ${range.oldest} → ${range.newest}`);

  // ── E/F. Older vs newer than 30d (dated only) ─────────────────────────
  const age = await one(
    `SELECT
       count(*) FILTER (WHERE "postedAtDate" < now() - interval '${MAX_AGE_DAYS} days')::int AS older_30d,
       count(*) FILTER (WHERE "postedAtDate" >= now() - interval '${MAX_AGE_DAYS} days')::int AS newer_30d
     FROM jobs WHERE "postedAtDate" IS NOT NULL`
  );
  console.log(`\n[E/F] dated rows: older_than_30d=${age.older_30d}  newer_30d=${age.newer_30d}`);

  // ── G/H. Old jobs by active flag ──────────────────────────────────────
  const oldActive = await one(
    `SELECT count(*) FILTER (WHERE "isActive")::int AS old_active,
            count(*) FILTER (WHERE NOT "isActive")::int AS old_inactive
     FROM jobs WHERE "postedAtDate" IS NOT NULL AND "postedAtDate" < now() - interval '${MAX_AGE_DAYS} days'`
  );
  console.log(`[G/H] old>30d: ACTIVE=${oldActive.old_active}  INACTIVE=${oldActive.old_inactive}`);

  // ── I. API-visible count WITHOUT search/filter (getActiveJobWhereClause equivalent) ──
  // /api/jobs buildStructuredSearchSql base: isActive=true AND (expiresAt IS NULL OR expiresAt>NOW())
  // — NOTE: /api/jobs does NOT apply a 30-day recency WHERE clause.
  const apiJobs = await one(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" = true AND ("expiresAt" IS NULL OR "expiresAt" > now())`
  );
  console.log(`\n[I] /api/jobs base (isActive & unexpired, no source clamp) = ${apiJobs.n}`);

  // With free-tier source clamp (default allowedSources)
  const freeTier = ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "careers", "company_career"];
  const apiJobsFreeFixed = await one(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" = true AND ("expiresAt" IS NULL OR "expiresAt" > now())
       AND ("source" = ANY($1))`,
    [freeTier]
  );
  console.log(`[I2] same + free-tier source clamp (${freeTier.join(",")}) = ${apiJobsFreeFixed.n}`);

  // Careers-feed visibility (7-day / 168h window used by pipeline + UI count)
  const careersVisible = await one(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" = true AND ("expiresAt" IS NULL OR "expiresAt" > now())
       AND (source = 'careers' OR "sourceCategory" = 'COMPANY_CAREER')
       AND ("postedAtDate" IS NULL OR "postedAtDate" >= now() - interval '168 hours')`
  );
  console.log(`[I3] careers feed visible (168h window) = ${careersVisible.n}`);

  // Portal count — /api/portal-jobs?portal=all (source IN PORTAL_SOURCES)
  const portalSources = ["linkedin", "indeed", "internshala", "wellfound", "naukri", "foundit", "glassdoor", "jooble", "adzuna", "himalayas", "ziprecruiter"];
  const portalAll = await one(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" = true AND ("expiresAt" IS NULL OR "expiresAt" > now())
       AND ("source" = ANY($1))`,
    [portalSources]
  );
  console.log(`[I4] /api/portal-jobs?portal=all visible = ${portalAll.n}`);

  // ── Reconciliation equation ───────────────────────────────────────────
  const recon = await one(
    `SELECT
       count(*) FILTER (WHERE NOT "isActive")::int AS inactive,
       count(*) FILTER (WHERE "isActive" AND "source" IS NULL)::int AS active_null_source,
       count(*) FILTER (WHERE "isActive" AND "expiresAt" IS NOT NULL AND "expiresAt" <= now())::int AS active_expired,
       count(*) FILTER (WHERE "isActive" AND "postedAtDate" IS NOT NULL AND "postedAtDate" < now() - interval '${MAX_AGE_DAYS} days' AND ("expiresAt" IS NULL OR "expiresAt" > now()))::int AS active_old_hidden,
       count(*) FILTER (WHERE "isActive" AND "postedAtDate" IS NULL AND "fetchedAt" < now() - interval '${MAX_AGE_DAYS} days')::int AS active_dateless_stale_hidden,
       count(*) FILTER (WHERE "isActive" AND "postedAtDate" > now() + interval '1 hour')::int AS active_future_hidden
     FROM jobs`
  );
  console.log(`\n[RECON] inactive=${recon.inactive} nullSource=${recon.active_null_source} expiredActive=${recon.active_expired} oldActiveHidden=${recon.active_old_hidden} datelessStaleHidden=${recon.active_dateless_stale_hidden} futureHidden=${recon.active_future_hidden}`);

  // ── J2. What total-count API counts (careers + JOB_PORTAL, freshness clause) ──
  const tcCareers = await one(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" = true
       AND ("expiresAt" IS NULL OR "expiresAt" > now())
       AND ("postedAtDate" IS NULL OR ("postedAtDate" <= now() + interval '1 hour' AND "postedAtDate" >= now() - interval '${MAX_AGE_DAYS} days'))
       AND (("expiresAt" IS NOT NULL AND "expiresAt" > now()) OR ("expiresAt" IS NULL AND "postedAtDate" IS NULL AND "fetchedAt" >= now() - interval '${MAX_AGE_DAYS} days') OR ("expiresAt" IS NULL AND "postedAtDate" >= now() - interval '${MAX_AGE_DAYS} days'))
       AND (source = 'careers' OR "sourceCategory" = 'COMPANY_CAREER')`
  );
  const tcPortal = await one(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" = true
       AND ("expiresAt" IS NULL OR "expiresAt" > now())
       AND ("postedAtDate" IS NULL OR ("postedAtDate" <= now() + interval '1 hour' AND "postedAtDate" >= now() - interval '${MAX_AGE_DAYS} days'))
       AND (("expiresAt" IS NOT NULL AND "expiresAt" > now()) OR ("expiresAt" IS NULL AND "postedAtDate" IS NULL AND "fetchedAt" >= now() - interval '${MAX_AGE_DAYS} days') OR ("expiresAt" IS NULL AND "postedAtDate" >= now() - interval '${MAX_AGE_DAYS} days'))
       AND "sourceCategory" = 'JOB_PORTAL'`
  );
  console.log(`\n[J2] total-count API: careers=${tcCareers.n} + portal=${tcPortal.n} = ${tcCareers.n + tcPortal.n}`);

  // ── Deletion candidates: valid postedAtDate < now()-30d ───────────────
  const cand = await one(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE "isActive")::int AS active,
            count(*) FILTER (WHERE NOT "isActive")::int AS inactive
     FROM jobs
     WHERE "postedAtDate" IS NOT NULL AND "postedAtDate" < now() - interval '${MAX_AGE_DAYS} days'`
  );
  console.log(`\n[DELETE-CANDIDATES] total=${cand.total} (active=${cand.active}, inactive=${cand.inactive})`);

  const candBySource = await pool.query(
    `SELECT COALESCE(source,'(null)') AS source, count(*)::int AS n
     FROM jobs WHERE "postedAtDate" IS NOT NULL AND "postedAtDate" < now() - interval '${MAX_AGE_DAYS} days'
     GROUP BY 1 ORDER BY n DESC`
  );
  console.table(candBySource.rows);

  const candRange = await one(
    `SELECT min("postedAtDate")::text AS oldest, max("postedAtDate")::text AS newest
     FROM jobs WHERE "postedAtDate" IS NOT NULL AND "postedAtDate" < now() - interval '${MAX_AGE_DAYS} days'`
  );
  console.log(`[DELETE-CANDIDATES] oldest=${candRange.oldest}  newest=${candRange.newest}`);

  // ── FK cascade exposure before delete ─────────────────────────────────
  const fks = await pool.query(
    `SELECT conname AS constraint, conrelid::regclass AS child_table,
            CASE confdeltype WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL' WHEN 'r' THEN 'RESTRICT' ELSE 'NO ACTION' END AS on_delete
     FROM pg_constraint
     WHERE confrelid = 'jobs'::regclass`
  );
  console.log("\n[FK] tables referencing jobs (on_delete):");
  console.table(fks.rows);

  const childCounts = await one(
    `SELECT
       (SELECT count(*) FROM saved_jobs sj JOIN jobs j ON sj."jobId" = j.id WHERE j."postedAtDate" IS NOT NULL AND j."postedAtDate" < now() - interval '${MAX_AGE_DAYS} days')::int AS saved_jobs_affected,
       (SELECT count(*) FROM applications a JOIN jobs j ON a."jobId" = j.id WHERE j."postedAtDate" IS NOT NULL AND j."postedAtDate" < now() - interval '${MAX_AGE_DAYS} days')::int AS applications_affected,
       (SELECT count(*) FROM user_jobs uj JOIN jobs j ON uj."jobId" = j.id WHERE j."postedAtDate" IS NOT NULL AND j."postedAtDate" < now() - interval '${MAX_AGE_DAYS} days')::int AS user_jobs_affected,
       (SELECT count(*) FROM shared_job_links sl JOIN jobs j ON sl."jobId" = j.id WHERE j."postedAtDate" IS NOT NULL AND j."postedAtDate" < now() - interval '${MAX_AGE_DAYS} days')::int AS shared_links_affected,
       (SELECT count(*) FROM activities ac JOIN jobs j ON ac."jobId" = j.id WHERE j."postedAtDate" IS NOT NULL AND j."postedAtDate" < now() - interval '${MAX_AGE_DAYS} days')::int AS activities_affected,
       (SELECT count(*) FROM reports rp JOIN jobs j ON rp."jobId" = j.id WHERE j."postedAtDate" IS NOT NULL AND j."postedAtDate" < now() - interval '${MAX_AGE_DAYS} days')::int AS reports_affected`
  );
  console.log(`[FK] child rows on deletion candidates:`, childCounts);

  await pool.end();
  console.log(`\nDONE read-only in ${((Date.now() - t0) / 1000).toFixed(1)}s — NO WRITES PERFORMED`);
}

main().catch((e) => { console.error(e); process.exit(1); });
