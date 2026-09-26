import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

async function main() {
  const totals = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE "isActive")::int AS active,
            count(*) FILTER (WHERE NOT "isActive")::int AS inactive
     FROM jobs`
  );
  console.log("JOBS TABLE", totals.rows[0]);

  // NULL fingerprints are NEVER duplicate groups: SQL GROUP BY lumps every NULL
  // into one bucket, so 270 active rows with fingerprint = NULL would otherwise
  // be reported as a bogus "1 duplicate group". Only rows with a real
  // fingerprint participate in duplicate detection.
  const dup = await pool.query(
    `SELECT count(*)::int AS active_dups
     FROM (SELECT fingerprint FROM jobs WHERE "isActive" AND fingerprint IS NOT NULL GROUP BY fingerprint HAVING count(*) > 1) d`
  );
  console.log("Active duplicate fingerprints remaining:", dup.rows[0].active_dups);

  const groups = await pool.query(
    `SELECT count(*)::int AS active_groups FROM (SELECT DISTINCT fingerprint FROM jobs WHERE "isActive" AND fingerprint IS NOT NULL) g`
  );
  console.log("Unique active fingerprints:", groups.rows[0].active_groups);

  // Transparency: rows without a fingerprint are NOT a duplicate group.
  const noFp = await pool.query(
    `SELECT count(*)::int AS active_no_fp FROM jobs WHERE "isActive" AND fingerprint IS NULL`
  );
  console.log("Active rows with NULL fingerprint (not a duplicate group):", noFp.rows[0].active_no_fp);

  // orphaned references check
  for (const t of ["saved_jobs", "applications", "user_jobs"]) {
    const o = await pool.query(
      `SELECT count(*)::int AS orphans FROM ${t} s LEFT JOIN jobs j ON j.id = s."jobId" WHERE j.id IS NULL`
    );
    console.log(`${t} orphaned refs (job deleted):`, o.rows[0].orphans);
  }
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
