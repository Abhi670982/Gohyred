/**
 * DELETE — Jobs with a valid postedAtDate strictly older than 30 days.
 *
 * Safety properties:
 *  - Age field: jobs."postedAtDate" (source posting timestamp; the field the
 *    app's freshness logic in src/lib/job-freshness.ts is defined on).
 *  - Cutoff: now() - interval '30 days' evaluated by the DATABASE clock.
 *  - NULL / future-dated jobs are NEVER touched.
 *  - Only the jobs table (FK cascades handle saved_jobs/applications/user_jobs
 *    — explicitly approved; activities/reports are SET NULL).
 *  - Bounded batches (DELETE ... WHERE id IN (SELECT ... LIMIT n)) — one
 *    statement per batch, small transactions, sequential, stop on error.
 *  - Single connection (DIRECT_URL), no crawler/API traffic.
 *  - After completion: bumps jobs cache versions via the existing
 *    jobs-cache.ts mechanism (bumpJobsVersion + source versions), which is the
 *    same invalidation path the crawler uses.
 *
 * Usage: npx tsx --env-file=.env scripts/delete-jobs-older-than-30d.ts
 *        DRY_RUN=1 to preview without deleting.
 */
import "dotenv/config";
import { Pool } from "pg";

const BATCH = parseInt(process.env.BATCH_SIZE || "500", 10);
const SLEEP_MS = parseInt(process.env.SLEEP_MS || "500", 10);

const pool = new Pool({
  connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
  max: 1,
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const dryRun = process.env.DRY_RUN === "1";
  console.log(`DELETE older-than-30d jobs | batch=${BATCH} sleep=${SLEEP_MS}ms dryRun=${dryRun}`);

  const cutoffRow = await pool.query(`SELECT (now() - interval '30 days')::text AS cutoff, now()::text AS now`);
  console.log(`DB now()=${cutoffRow.rows[0].now}  cutoff=${cutoffRow.rows[0].cutoff}`);

  // Pre-delete candidate snapshot (exact same predicate as the DELETE)
  const pre = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE "isActive")::int AS active,
            count(*) FILTER (WHERE NOT "isActive")::int AS inactive,
            min("postedAtDate")::text AS oldest,
            max("postedAtDate")::text AS newest
     FROM jobs WHERE "postedAtDate" IS NOT NULL AND "postedAtDate" < now() - interval '30 days'`
  );
  const p = pre.rows[0];
  console.log(`Candidates: total=${p.total} active=${p.active} inactive=${p.inactive} oldest=${p.oldest} newest=${p.newest}`);

  if (dryRun) {
    const bySource = await pool.query(
      `SELECT COALESCE(source,'(null)') AS source, count(*)::int AS n
       FROM jobs WHERE "postedAtDate" IS NOT NULL AND "postedAtDate" < now() - interval '30 days'
       GROUP BY 1 ORDER BY n DESC`
    );
    console.table(bySource.rows);
    await pool.end();
    console.log("DRY RUN — nothing deleted.");
    return;
  }

  let deletedTotal = 0;
  const batchTimings: number[] = [];
  const startedAt = Date.now();

  while (true) {
    const t0 = Date.now();
    // ONE statement per batch: Postgres computes the id subquery once, deletes
    // exactly LIMIT rows, cascade fires within the same small transaction.
    const res = await pool.query(
      `DELETE FROM jobs
       WHERE id IN (
         SELECT id FROM jobs
         WHERE "postedAtDate" IS NOT NULL
           AND "postedAtDate" < now() - interval '30 days'
         LIMIT $1
       )`,
      [BATCH]
    );
    const ms = Date.now() - t0;
    batchTimings.push(ms);
    deletedTotal += res.rowCount || 0;
    process.stdout.write(`  batch ${batchTimings.length}: -${res.rowCount} rows in ${ms}ms (cumulative ${deletedTotal})\n`);

    if ((res.rowCount || 0) < BATCH) break; // last partial batch → done
    await sleep(SLEEP_MS);
  }

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`\nDELETED ${deletedTotal} job rows in ${batchTimings.length} batches over ${elapsed}s`);
  console.log(`Batch time ms: min=${Math.min(...batchTimings)} max=${Math.max(...batchTimings)} avg=${Math.round(batchTimings.reduce((a, b) => a + b, 0) / batchTimings.length)}`);

  // ── Post-delete verification ─────────────────────────────────────────
  const post = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE "isActive")::int AS active,
            count(*) FILTER (WHERE NOT "isActive")::int AS inactive,
            count(*) FILTER (WHERE "postedAtDate" IS NULL)::int AS null_date,
            count(*) FILTER (WHERE "postedAtDate" > now() + interval '1 hour')::int AS future_date,
            count(*) FILTER (WHERE "postedAtDate" IS NOT NULL AND "postedAtDate" < now() - interval '30 days')::int AS remaining_old
     FROM jobs`
  );
  const v = post.rows[0];
  console.log(`\nPOST-DELETE: total=${v.total} active=${v.active} inactive=${v.inactive} nullDate=${v.null_date} futureDate=${v.future_date} remainingOlderThan30d=${v.remaining_old}`);

  const apiVisible = await pool.query(
    `SELECT
       (SELECT count(*)::int FROM jobs WHERE "isActive" = true AND ("expiresAt" IS NULL OR "expiresAt" > now()))::int AS jobs_base,
       (SELECT count(*)::int FROM jobs WHERE "isActive" = true AND ("expiresAt" IS NULL OR "expiresAt" > now())
          AND "source" IN ('careers'))::int AS careers_tab,
       (SELECT count(*)::int FROM jobs WHERE "isActive" = true AND ("expiresAt" IS NULL OR "expiresAt" > now())
          AND "source" = ANY($1))::int AS portals_tab`,
    [["linkedin", "indeed", "internshala", "wellfound", "naukri", "foundit", "glassdoor", "jooble", "adzuna", "himalayas", "ziprecruiter"]]
  );
  const a = apiVisible.rows[0];
  console.log(`API-visible: /api/jobs base=${a.jobs_base} | careers tab=${a.careers_tab} | portals tab=${a.portals_tab} | UI combined=${a.careers_tab + a.portals_tab}`);

  const bySource = await pool.query(
    `SELECT COALESCE(source,'(null)') AS source,
            count(*)::int AS total,
            count(*) FILTER (WHERE "isActive")::int AS active
     FROM jobs GROUP BY 1 ORDER BY total DESC`
  );
  console.log("Remaining by source:");
  console.table(bySource.rows);

  // ── Cache invalidation: existing version-bump mechanism (same as crawler) ──
  console.log("\nBumping jobs cache versions (jobs-cache.ts mechanism)…");
  const { getRedisClient } = await import("../src/lib/redis");
  const redis = getRedisClient();
  if (!redis) {
    console.warn("Redis not reachable — versions NOT bumped. Cache entries will age out naturally (TTL 6h + 1h stale).");
  } else {
    const { bumpJobsVersion, bumpSourceVersion } = await import("../src/lib/jobs-cache");
    const v1 = await bumpJobsVersion();
    const v2 = await bumpSourceVersion("careers");
    const v3 = await bumpSourceVersion("portals");
    console.log(`Bumped: jobs:version=${v1} careers=${v2} portals=${v3}`);
    // Also delete the total-count cached response (its own 5-min key, safe to drop)
    try {
      await redis.del("jobs:total-count");
      console.log("Deleted jobs:total-count cache key.");
    } catch { /* non-fatal */ }
    redis.disconnect();
  }

  await pool.end();
  console.log("\nDONE.");
}

main().catch(async (e) => {
  console.error("ERROR — stopping after error (no further batches):", e);
  try { await pool.end(); } catch {}
  process.exit(1);
});
