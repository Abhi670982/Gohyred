/**
 * READ-ONLY diagnostic for the jobs pipeline.
 * Quantifies: total / active / inactive / expired / duplicate jobs,
 * dedupe-hash collisions, category/source breakdown, and API eligibility.
 * It never writes to the database.
 */
import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

async function q<T = any>(label: string, sql: string, params?: any[]): Promise<T> {
  const t0 = Date.now();
  try {
    const res = await pool.query(sql, params);
    console.log(`\n=== ${label} (${Date.now() - t0}ms) ===`);
    for (const row of res.rows) {
      console.log("  " + JSON.stringify(row));
    }
    return res.rows as T;
  } catch (err: any) {
    console.log(`\n=== ${label} FAILED: ${err.message} ===`);
    return [] as any;
  }
}

async function scalar(label: string, sql: string, params?: any[]): Promise<void> {
  const rows = await q<{ n: string }[]>(label, sql, params);
  if (rows && rows[0]) console.log(`  → ${rows[0].n}`);
}

async function main() {
  const now = new Date();
  const maxAgeCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const futureCutoff = new Date(now.getTime() + 60 * 60 * 1000);

  console.log("==============================");
  console.log("JOB PIPELINE DIAGNOSTICS");
  console.log(`now: ${now.toISOString()}`);
  console.log("==============================");

  await scalar("TOTAL JOBS (jobs table)", `SELECT count(*)::text AS n FROM jobs`);
  await scalar("ACTIVE (isActive=true)", `SELECT count(*)::text AS n FROM jobs WHERE "isActive" = true`);
  await scalar("INACTIVE (isActive=false)", `SELECT count(*)::text AS n FROM jobs WHERE "isActive" = false`);
  await scalar("EXPLICITLY EXPIRED (expiresAt <= now)", `SELECT count(*)::text AS n FROM jobs WHERE "expiresAt" IS NOT NULL AND "expiresAt" <= now()`);
  await scalar("HAS EXPIRY", `SELECT count(*)::text AS n FROM jobs WHERE "expiresAt" IS NOT NULL`);
  await scalar("STALE >30d no expiry (would be filtered)", `SELECT count(*)::text AS n FROM jobs WHERE "expiresAt" IS NULL AND "postedAtDate" < $1`, [maxAgeCutoff]);
  await scalar("FUTURE-DATED (>now+1h)", `SELECT count(*)::text AS n FROM jobs WHERE "postedAtDate" > $1`, [futureCutoff]);
  await scalar("NULL postedAtDate", `SELECT count(*)::text AS n FROM jobs WHERE "postedAtDate" IS NULL`);
  await scalar("MISSING title", `SELECT count(*)::text AS n FROM jobs WHERE title IS NULL OR title = ''`);
  await scalar("MISSING company", `SELECT count(*)::text AS n FROM jobs WHERE company IS NULL OR company = ''`);
  await scalar("MISSING applyUrl AND sourceUrl", `SELECT count(*)::text AS n FROM jobs WHERE ("applyUrl" IS NULL OR "applyUrl" = '') AND ("sourceUrl" IS NULL OR "sourceUrl" = '')`);
  await scalar("MISSING source", `SELECT count(*)::text AS n FROM jobs WHERE source IS NULL OR source = ''`);
  await scalar("NULL dedupeHash", `SELECT count(*)::text AS n FROM jobs WHERE "dedupeHash" IS NULL`);
  await scalar("PORTAL_JOBS table total", `SELECT count(*)::text AS n FROM portal_jobs`);

  console.log("\n--- ELIGIBLE per getActiveJobWhereClause (isActive + not expired + not stale + not future) ---");
  await scalar("ELIGIBLE (active & fresh)", `SELECT count(*)::text AS n FROM jobs WHERE "isActive" = true AND "postedAtDate" <= $1 AND (("expiresAt" > now()) OR ("expiresAt" IS NULL AND "postedAtDate" >= $2))`, [futureCutoff, maxAgeCutoff]);

  console.log("\n--- SOURCE BREAKDOWN (all jobs) ---");
  await q("source", `SELECT COALESCE(source, '(null)') AS source, count(*) AS n FROM jobs GROUP BY source ORDER BY n DESC`);

  console.log("\n--- SOURCE CATEGORY BREAKDOWN (all jobs) ---");
  await q("category", `SELECT COALESCE("sourceCategory"::text, '(null)') AS category, count(*) AS n FROM jobs GROUP BY "sourceCategory" ORDER BY n DESC`);

  console.log("\n--- SOURCE CATEGORY BREAKDOWN (eligible only) ---");
  await q("category-eligible", `SELECT COALESCE("sourceCategory"::text, '(null)') AS category, count(*) AS n FROM jobs WHERE "isActive" = true AND "postedAtDate" <= $1 AND (("expiresAt" > now()) OR ("expiresAt" IS NULL AND "postedAtDate" >= $2)) GROUP BY "sourceCategory" ORDER BY n DESC`, [futureCutoff, maxAgeCutoff]);

  console.log("\n--- SOURCE × CATEGORY (eligible only) ---");
  await q("source-category", `SELECT COALESCE(source, '(null)') AS source, COALESCE("sourceCategory"::text, '(null)') AS category, count(*) AS n FROM jobs WHERE "isActive" = true AND "postedAtDate" <= $1 AND (("expiresAt" > now()) OR ("expiresAt" IS NULL AND "postedAtDate" >= $2)) GROUP BY source, "sourceCategory" ORDER BY n DESC LIMIT 30`, [futureCutoff, maxAgeCutoff]);

  console.log("\n--- DEDUPE ANALYSIS ---");
  await scalar("Rows WITH dedupeHash", `SELECT count(*)::text AS n FROM jobs WHERE "dedupeHash" IS NOT NULL`);
  await scalar("DISTINCT dedupeHash values", `SELECT count(DISTINCT "dedupeHash")::text AS n FROM jobs WHERE "dedupeHash" IS NOT NULL`);
  await scalar("Duplicate dedupeHash groups (hash appearing >1x, excluding NULLs)", `SELECT count(*)::text AS n FROM (SELECT "dedupeHash" FROM jobs WHERE "dedupeHash" IS NOT NULL GROUP BY "dedupeHash" HAVING count(*) > 1) x`);
  await scalar("Rows participating in duplicate dedupeHash groups", `SELECT count(*)::text AS n FROM jobs WHERE "dedupeHash" IS NOT NULL AND "dedupeHash" IN (SELECT "dedupeHash" FROM jobs WHERE "dedupeHash" IS NOT NULL GROUP BY "dedupeHash" HAVING count(*) > 1)`);

  console.log("\n--- DUPLICATE GROUPS (top 20 by size) ---");
  await q("dup-groups", `SELECT "dedupeHash", count(*) AS n, min(title) AS title, min(company) AS company, array_agg(DISTINCT source) AS sources, array_agg(DISTINCT "sourceCategory") AS cats FROM jobs WHERE "dedupeHash" IS NOT NULL GROUP BY "dedupeHash" HAVING count(*) > 1 ORDER BY n DESC LIMIT 20`);

  console.log("\n--- CROSS-SOURCE DUPLICATE CANDIDATES (title+company+location identical, different dedupeHash) ---");
  await q("title-company-loc-dup", `SELECT lower(trim(title)) AS title, lower(trim(company)) AS company, lower(trim(coalesce(location,''))) AS location, count(*) AS n, array_agg(DISTINCT source) AS sources, count(DISTINCT "dedupeHash") AS distinct_hashes FROM jobs WHERE "isActive" = true GROUP BY 1,2,3 HAVING count(*) > 1 AND count(DISTINCT "dedupeHash") > 1 ORDER BY n DESC LIMIT 25`);

  console.log("\n--- POSTED-DATE AGE DISTRIBUTION (all jobs) ---");
  await q("age-buckets", `SELECT CASE
    WHEN "postedAtDate" >= now() - interval '7 days' THEN '0-7d'
    WHEN "postedAtDate" >= now() - interval '30 days' THEN '8-30d'
    WHEN "postedAtDate" IS NULL THEN 'null'
    ELSE '>30d' END AS bucket, count(*) AS n FROM jobs GROUP BY 1 ORDER BY 1`);

  await pool.end();
  console.log("\nDone.");
}

main().catch((e) => { console.error(e); process.exit(1); });
