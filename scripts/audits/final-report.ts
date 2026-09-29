import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

const q = async (label: string, sql: string, args: any[] = []) => {
  const r = await pool.query(sql, args);
  console.log(`${label}:`, JSON.stringify(r.rows[0] || r.rows));
};

async function main() {
  console.log("========== FINAL DIAGNOSTIC REPORT ==========\n");

  await q("Total rows", `SELECT count(*)::int AS n FROM jobs`);
  await q("Active rows", `SELECT count(*)::int AS n FROM jobs WHERE "isActive"`);
  await q("Inactive rows", `SELECT count(*)::int AS n FROM jobs WHERE NOT "isActive"`);
  await q("Active duplicate fingerprints", `SELECT count(*)::int AS n FROM (SELECT fingerprint FROM jobs WHERE "isActive" GROUP BY fingerprint HAVING count(*) > 1) d`);
  await q("Unique active fingerprints", `SELECT count(DISTINCT fingerprint)::int AS n FROM jobs WHERE "isActive"`);
  await q("Active rows with NULL fingerprint", `SELECT count(*)::int AS n FROM jobs WHERE "isActive" AND fingerprint IS NULL`);

  const maxAge = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const future = new Date(Date.now() + 60 * 60 * 1000);
  const eligible = await pool.query(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" AND "postedAtDate" <= $1 AND (("expiresAt" > now()) OR ("expiresAt" IS NULL AND "postedAtDate" >= $2))`,
    [future, maxAge]
  );
  console.log("\nELIGIBLE (active & not expired & not stale):", eligible.rows[0].n);

  await q("Eligible by category", `SELECT COALESCE("sourceCategory"::text,'(null)') AS cat, count(*)::int AS n FROM jobs
    WHERE "isActive" AND "postedAtDate" <= $1 AND (("expiresAt" > now()) OR ("expiresAt" IS NULL AND "postedAtDate" >= $2))
    GROUP BY 1 ORDER BY n DESC`, [future, maxAge]);

  await q("Eligible by source", `SELECT COALESCE(source,'(null)') AS src, count(*)::int AS n FROM jobs
    WHERE "isActive" AND "postedAtDate" <= $1 AND (("expiresAt" > now()) OR ("expiresAt" IS NULL AND "postedAtDate" >= $2))
    GROUP BY 1 ORDER BY n DESC LIMIT 15`, [future, maxAge]);

  // Careers split by age
  const age = await pool.query(
    `SELECT CASE WHEN "postedAtDate" >= now() - interval '7 days' THEN '0-7d'
                 WHEN "postedAtDate" >= now() - interval '10 days' THEN '8-10d'
                 WHEN "postedAtDate" >= now() - interval '30 days' THEN '11-30d' END AS bucket, count(*)::int AS n
     FROM jobs
     WHERE "isActive" AND (source = 'careers' OR "sourceCategory"::text = 'COMPANY_CAREER')
       AND "postedAtDate" <= $1 AND (("expiresAt" > now()) OR ("expiresAt" IS NULL AND "postedAtDate" >= $2))
     GROUP BY 1 ORDER BY 1`, [future, maxAge]
  );
  console.log("\nCareers eligible by age bucket:");
  console.table(age.rows);

  // Reference integrity
  for (const t of ["saved_jobs", "applications", "user_jobs"]) {
    const o = await pool.query(`SELECT count(*)::int AS orphans FROM ${t} s LEFT JOIN jobs j ON j.id = s."jobId" WHERE j.id IS NULL`);
    const i = await pool.query(`SELECT count(*)::int AS inactive FROM ${t} s JOIN jobs j ON j.id = s."jobId" WHERE NOT j."isActive"`);
    console.log(`${t}: orphans=${o.rows[0].orphans}, pointing-to-inactive=${i.rows[0].inactive}`);
  }

  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
