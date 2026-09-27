/**
 * READ-ONLY INACTIVE-JOB BREAKDOWN AUDIT — no writes, no deletes.
 *
 * Answers "exactly why are jobs inactive" using the SAME canonical semantics
 * as src/lib/job-freshness.ts (MAX_JOB_AGE_DAYS = 30):
 *   - expired:   expiresAt set and <= now (crawler expiry / job-reconciliation.ts)
 *   - stale:     no expiry + postedAtDate older than the freshness limit
 *   - stale-null: dateless row fetched older than the freshness limit
 *   - future:     postedAtDate > now + 1h (suspicious)
 *   - fresh:      still within the freshness limit → explicitly deactivated
 *
 * Run: npx tsx --env-file=.env scripts/audit-inactive-breakdown.ts
 */
import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({
  connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
  max: 3,
});

async function one(sql: string, params: unknown[] = []) {
  const r = await pool.query(sql, params);
  return r.rows[0];
}

async function main() {
  const t0 = Date.now();
  console.log("=".repeat(78));
  console.log("INACTIVE JOBS — READ-ONLY BREAKDOWN");
  console.log(`ran at ${new Date().toISOString().slice(0, 19)}Z`);
  console.log("=".repeat(78));

  const dbNow = await one(`SELECT now() AT TIME ZONE 'UTC' AS now_utc`);
  console.log(`DB now(): ${dbNow.now_utc}\n`);

  // ── 1. Global status counts ────────────────────────────────────────────
  const status = await one(`
    SELECT
      count(*) AS total,
      count(*) FILTER (WHERE "isActive") AS active,
      count(*) FILTER (WHERE NOT "isActive") AS inactive
    FROM jobs`);
  console.log("1. STATUS");
  console.log(`   total:   ${status.total.toLocaleString()}`);
  console.log(`   active:  ${status.active.toLocaleString()}`);
  console.log(`   inactive:${status.inactive.toLocaleString()}`);
  console.log(`   inactive%: ${((status.inactive / status.total) * 100).toFixed(1)}%\n`);

  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  // ── 2. Why is each inactive row inactive (reason attribution) ──────────
  console.log("2. INACTIVE-BY-REASON (canonical freshness semantics)");
  const byReason = await pool.query(`
    WITH inactive AS (
      SELECT * FROM jobs WHERE "isActive" = false
    ), reasons AS (
      SELECT id,
        CASE
          WHEN "expiresAt" IS NOT NULL AND "expiresAt" <= NOW() THEN 'expired (source expiry / reconciliation)'
          WHEN "expiresAt" IS NULL AND "postedAtDate" IS NOT NULL AND "postedAtDate" < $1::timestamptz THEN 'stale — older than 30d freshness limit'
          WHEN "expiresAt" IS NULL AND "postedAtDate" IS NULL AND "fetchedAt" < $1::timestamptz THEN 'stale dateless — fetched older than 30d'
          WHEN "postedAtDate" IS NOT NULL AND "postedAtDate" > $2::timestamptz THEN 'future-dated (suspicious)'
          WHEN "postedAtDate" IS NULL AND "fetchedAt" >= $1::timestamptz THEN 'dateless + freshly fetched (explicitly off)'
          WHEN "postedAtDate" >= $1::timestamptz THEN 'recently valid (explicitly deactivated)'
          ELSE 'unknown'
        END AS reason
      FROM inactive
    )
    SELECT reason, count(*)::int AS n FROM reasons GROUP BY reason ORDER BY n DESC`, [cutoff, future]);
  byReason.rows.forEach((r) => console.log(`   ${String(r.reason).padEnd(55)} ${r.n.toLocaleString()}`));
  console.log(`   ${"UNIVERSAL (all inactive):".padEnd(55)} ${status.inactive.toLocaleString()}\n`);

  // ── 3. Inactive by source ──────────────────────────────────────────────
  console.log("3. INACTIVE BY SOURCE");
  const bySource = await pool.query(`
    SELECT COALESCE(source, '(null)') AS source,
           count(*)::int AS n,
           count(*) FILTER (WHERE "expiresAt" IS NOT NULL AND "expiresAt" <= NOW())::int AS expired
    FROM jobs WHERE "isActive" = false
    GROUP BY 1 ORDER BY n DESC`);
  bySource.rows.forEach((r) => console.log(`   ${String(r.source).padEnd(18)} ${r.n.toLocaleString()}  (expired: ${r.expired.toLocaleString()})`));
  console.log("");

  // ── 4. Inactive by age (best reference: postedAtDate → fetchedAt → updatedAt) ──
  console.log("4. INACTIVE BY AGE (COALESCE(postedAtDate, fetchedAt, updatedAt))");
  const byAge = await pool.query(`
    SELECT
      count(*) FILTER (WHERE age < 8)::int                         AS d_0_7,
      count(*) FILTER (WHERE age >= 8  AND age < 31)::int          AS d_8_30,
      count(*) FILTER (WHERE age >= 31 AND age < 61)::int          AS d_31_60,
      count(*) FILTER (WHERE age >= 61 AND age < 91)::int          AS d_61_90,
      count(*) FILTER (WHERE age >= 91)::int                       AS d_90plus
    FROM (
      SELECT COALESCE("postedAtDate", "fetchedAt", "updatedAt") AS ref,
             EXTRACT(EPOCH FROM (NOW() - COALESCE("postedAtDate", "fetchedAt", "updatedAt"))) / 86400 AS age
      FROM jobs WHERE "isActive" = false
    ) t`);
  const a = byAge.rows[0];
  const sumAge = a.d_0_7 + a.d_8_30 + a.d_31_60 + a.d_61_90 + a.d_90plus;
  console.log(`   0–7  days:  ${a.d_0_7.toLocaleString()}`);
  console.log(`   8–30 days:  ${a.d_8_30.toLocaleString()}`);
  console.log(`   31–60 days: ${a.d_31_60.toLocaleString()}`);
  console.log(`   61–90 days: ${a.d_61_90.toLocaleString()}`);
  console.log(`   90+ days:   ${a.d_90plus.toLocaleString()}`);
  console.log(`   (sum: ${sumAge.toLocaleString()}, remainder no-ref: ${(status.inactive - sumAge).toLocaleString()})\n`);

  // ── 5. Field-level anomalies ───────────────────────────────────────────
  console.log("5. FIELD-LEVEL ANOMALIES");
  const anom = await one(`
    SELECT
      (SELECT count(*) FROM jobs)::int                                                     AS all_null_posted,
      (SELECT count(*) FROM jobs WHERE "postedAtDate" IS NULL)::int                        AS null_posted_all,
      (SELECT count(*) FROM jobs WHERE "isActive" = false AND "postedAtDate" IS NULL)::int AS null_posted_inactive,
      (SELECT count(*) FROM jobs WHERE "postedAtDate" > $1::timestamptz)::int              AS future_posted_all,
      (SELECT count(*) FROM jobs WHERE "isActive" = false AND "postedAtDate" > $1::timestamptz)::int AS future_posted_inactive,
      (SELECT count(*) FROM jobs WHERE "expiresAt" IS NOT NULL AND "expiresAt" <= NOW())::int AS expired_all,
      (SELECT count(*) FROM jobs WHERE "isActive" = false AND "expiresAt" IS NOT NULL AND "expiresAt" <= NOW())::int AS expired_inactive,
      (SELECT count(*) FROM jobs WHERE "isActive" = true AND "expiresAt" IS NOT NULL AND "expiresAt" <= NOW())::int AS expired_but_active
    `, [future]);
  console.log(`   NULL postedAtDate (all)     : ${anom.null_posted_all.toLocaleString()}`);
  console.log(`   NULL postedAtDate (inactive): ${anom.null_posted_inactive.toLocaleString()}`);
  console.log(`   future postedAtDate (all)   : ${anom.future_posted_all.toLocaleString()}`);
  console.log(`   future postedAtDate (inact) : ${anom.future_posted_inactive.toLocaleString()}`);
  console.log(`   expired expiresAt (all)     : ${anom.expired_all.toLocaleString()}`);
  console.log(`   expired expiresAt (inactive): ${anom.expired_inactive.toLocaleString()}`);
  console.log(`   expired but isActive=true   : ${anom.expired_but_active.toLocaleString()}  (cron-candidate)`);
  console.log("");

  // ── 6. Recently deactivated (updatedAt, reliable-ish proxy) ────────────
  console.log("6. RECENTLY DEACTIVATED (updatedAt, inactive)");
  for (const [label, days] of [["last 7 days", 7], ["last 30 days", 30], ["last 60 days", 60]] as const) {
    const r = await pool.query(
      `SELECT count(*)::int AS n FROM jobs WHERE "isActive" = false AND "updatedAt" >= NOW() - ($1::int || ' days')::interval`,
      [days]
    );
    console.log(`   inactive updated in ${label}: ${r.rows[0].n.toLocaleString()}`);
  }

  console.log(`\nDone in ${((Date.now() - t0) / 1000).toFixed(1)}s. No writes performed.`);
}

main().catch((e) => { console.error("Fatal:", e); process.exit(1); }).finally(() => pool.end());