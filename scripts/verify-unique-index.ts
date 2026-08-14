import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 2 });

async function main() {
  const idx = await pool.query(
    `SELECT indexname FROM pg_indexes WHERE tablename='jobs' AND indexname='jobs_active_fingerprint_key'`
  );
  console.log("Index present:", idx.rows.length === 1);

  // Prove the DB now rejects a second ACTIVE row with an existing fingerprint.
  // (Inactive rows may still share fingerprints — they are never displayed.)
  const fpRow = await pool.query(
    `SELECT fingerprint FROM jobs WHERE "isActive" AND fingerprint IS NOT NULL LIMIT 1`
  );
  const fp = fpRow.rows[0]?.fingerprint;
  if (fp) {
    try {
      await pool.query(
        `INSERT INTO jobs (id, title, company, "isActive", fingerprint, "postedAtDate", "fetchedAt", "createdAt", "updatedAt")
         VALUES (gen_random_uuid(), 'Dup Test', 'Dup Co', true, $1, now(), now(), now(), now())`,
        [fp]
      );
      console.log("DUPLICATE ACTIVE INSERT ALLOWED (BAD!)");
    } catch (e: any) {
      console.log(
        "Duplicate ACTIVE insert rejected by DB:",
        e.code === "23505" ? "unique_violation ✅" : e.code
      );
    }
  }

  // Sanity: inactive rows with shared fingerprints must still be allowed
  // (they are the legitimately-expired copies, never displayed).
  const inact = await pool.query(
    `SELECT j1.fingerprint FROM jobs j1 JOIN jobs j2 ON j1.fingerprint = j2.fingerprint
     WHERE NOT j1."isActive" AND NOT j2."isActive" AND j1.fingerprint IS NOT NULL AND j1.id < j2.id LIMIT 1`
  );
  if (inact.rows.length > 0) {
    try {
      await pool.query(
        `INSERT INTO jobs (id, title, company, "isActive", fingerprint, "postedAtDate", "fetchedAt", "createdAt", "updatedAt")
         VALUES (gen_random_uuid(), 'Inactive Dup Test', 'Inactive Co', false, $1, now(), now(), now(), now())`,
        [inact.rows[0].fingerprint]
      );
      console.log("INACTIVE duplicate insert allowed (expected ✅ — inactive copies are never displayed)");
    } catch (e: any) {
      console.log("Inactive duplicate insert unexpectedly rejected:", e.code);
    }
  } else {
    console.log("(no inactive fingerprint pairs in DB to test)");
  }

  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
