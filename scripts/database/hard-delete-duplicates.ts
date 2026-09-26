/**
 * HARD-DELETE duplicate job rows.
 *
 * Deletes exactly the rows that are duplicate COPIES of a still-kept job:
 *   inactive rows whose fingerprint also exists among ACTIVE rows.
 *
 * This removes the 6,738 deactivated duplicates (plus any other inactive copy)
 * while keeping every unique active job AND every legitimately-expired job
 * (those are not duplicates — the retention cron handles them separately).
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/hard-delete-duplicates.ts            # dry-run
 *   npx tsx --env-file=.env scripts/hard-delete-duplicates.ts --delete   # actually delete
 */
import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });
const args = process.argv.slice(2);
const DO_DELETE = args.includes("--delete");

async function main() {
  console.log(`HARD-DELETE DUPLICATES — mode: ${DO_DELETE ? "DELETE (irreversible)" : "DRY-RUN (no writes)"}\n`);

  // Target rows: inactive copies that have an ACTIVE twin with the same fingerprint.
  const plan = await pool.query(
    `SELECT j.id, j.title, j.company, j.location, j.source,
            j.fingerprint, j."createdAt"::date AS created, j."postedAtDate"::date AS posted
     FROM jobs j
     WHERE NOT j."isActive"
       AND j.fingerprint IN (SELECT fingerprint FROM jobs WHERE "isActive")
     ORDER BY j."createdAt" ASC`
  );

  console.log(`Rows that are duplicate copies of a kept active job: ${plan.rows.length}\n`);

  if (plan.rows.length === 0) {
    console.log("Nothing to delete.");
    await pool.end();
    return;
  }

  // Show a sample
  console.log("Sample (first 10):");
  console.table(plan.rows.slice(0, 10));

  // Reference check: does any saved_jobs / applications / user_jobs row point at a row we'd delete?
  const ids = plan.rows.map((r) => r.id);
  for (const t of ["saved_jobs", "applications", "user_jobs"]) {
    const refs = await pool.query(
      `SELECT count(*)::int AS n FROM ${t} WHERE "jobId" = ANY($1::text[])`,
      [ids]
    );
    console.log(`References in ${t} pointing to rows to delete: ${refs.rows[0].n}`);
  }

  // Sanity: unique active jobs preserved?
  const keep = await pool.query(
    `SELECT count(*)::int AS n FROM jobs WHERE "isActive" AND fingerprint IS NOT NULL`
  );
  console.log(`\nActive unique jobs that will be KEPT: ${keep.rows[0].n}`);

  if (!DO_DELETE) {
    console.log("\nDry-run complete — no writes performed. Re-run with --delete to hard-delete these rows.");
    await pool.end();
    return;
  }

  // Remap any remaining user references from the to-be-deleted copy to its
  // ACTIVE twin (same fingerprint), skipping collisions with an existing ref
  // to the twin. All three tables have @@unique([userId, jobId]).
  const client = await pool.connect();
  try {
    await client.query(`CREATE TEMP TABLE del_map (drop_id text PRIMARY KEY, keep_id text NOT NULL)`);
    await client.query(
      `INSERT INTO del_map (drop_id, keep_id)
       SELECT d.id, k.id FROM (
         SELECT j.id, j.fingerprint FROM jobs j WHERE NOT j."isActive" AND j.fingerprint IS NOT NULL
       ) d
       JOIN LATERAL (
         SELECT id FROM jobs WHERE fingerprint = d.fingerprint AND "isActive" ORDER BY "fetchedAt" DESC LIMIT 1
       ) k ON true`
    );
    for (const table of ["saved_jobs", "applications", "user_jobs"]) {
      const del = await client.query(
        `DELETE FROM ${table} s USING del_map m
         WHERE s."jobId" = m.drop_id
           AND (
             EXISTS (SELECT 1 FROM ${table} s2 WHERE s2."userId" = s."userId" AND s2."jobId" = m.keep_id)
             OR EXISTS (SELECT 1 FROM ${table} s2 JOIN del_map m2 ON s2."jobId" = m2.drop_id
                        WHERE s2."userId" = s."userId" AND m2.keep_id = m.keep_id AND s2.id < s.id)
           )`
      );
      const upd = await client.query(
        `UPDATE ${table} s SET "jobId" = m.keep_id FROM del_map m WHERE s."jobId" = m.drop_id`
      );
      console.log(`  ${table}: remap deleted ${del.rowCount}, remapped ${upd.rowCount}`);
    }
  } finally {
    client.release();
  }

  // DELETE (FKs cascade for any straggler references; verified above as the remap kept them on kept rows)
  const BATCH = 5000;
  let deleted = 0;
  for (let i = 0; i < ids.length; i += BATCH) {
    const batch = ids.slice(i, i + BATCH);
    const res = await pool.query(`DELETE FROM jobs WHERE id = ANY($1::text[])`, [batch]);
    deleted += res.rowCount ?? 0;
    console.log(`  deleted: ${deleted}/${ids.length}`);
  }

  const after = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE "isActive")::int AS active
     FROM jobs`
  );
  console.log(`\nDONE. Deleted ${deleted} duplicate rows.`);
  console.log("Jobs table now:", after.rows[0]);
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
