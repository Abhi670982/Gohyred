import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 2 });

async function main() {
  const portal = await pool.query(`SELECT count(*)::int AS n FROM portal_jobs`);
  console.log("[A] portal_jobs total:", portal.rows[0].n);
  const combined = await pool.query(`SELECT (SELECT count(*) FROM jobs)::int AS jobs_n, (SELECT count(*) FROM portal_jobs)::int AS portal_n`);
  console.log("[B] jobs + portal_jobs =", combined.rows[0].jobs_n + combined.rows[0].portal_n);

  const dups = await pool.query(
    `SELECT source, "sourceId", count(*)::int AS n, string_agg("id"::text, ', ') AS ids
     FROM jobs WHERE "sourceId" IS NOT NULL AND "sourceId" <> '' AND "isActive"
     GROUP BY source, "sourceId" HAVING count(*) > 1 ORDER BY n DESC LIMIT 10`
  );
  console.log("\n[C] source+sourceId active dup groups:");
  console.table(dups.rows);

  const expiredSpread = await pool.query(
    `SELECT min("postedAtDate")::date AS min_posted, max("postedAtDate")::date AS max_posted,
            min("expiresAt")::date AS min_exp, max("expiresAt")::date AS max_exp,
            min("fetchedAt")::date AS min_fetched, max("fetchedAt")::date AS max_fetched
     FROM jobs WHERE NOT "isActive" AND "expiresAt" IS NOT NULL AND "expiresAt" <= now()`
  );
  console.log("\n[D] 1,105 'expired' inactive jobs — date spread:");
  console.table(expiredSpread.rows);

  // what did the 8k figure likely refer to? Check max created row counts per day historically
  const hist = await pool.query(
    `SELECT date_trunc('day', "createdAt")::date AS day, count(*)::int AS created,
            count(*) FILTER (WHERE "isActive")::int AS now_active
     FROM jobs GROUP BY 1 ORDER BY 1 LIMIT 30`
  );
  console.log("\n[E] jobs created per day (last 30 days, showing current active of those):");
  console.table(hist.rows);

  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
