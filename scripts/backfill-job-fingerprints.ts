/**
 * BACKFILL: canonical job fingerprints + duplicate deactivation.
 *
 * Default (dry-run): computes canonical fingerprints for every Job row and
 * reports duplicate groups WITHOUT writing anything.
 *
 * --apply        : writes the `fingerprint` column for every row.
 * --deactivate   : additionally soft-deactivates (isActive=false) duplicate
 *                  active rows, keeping the single best record per fingerprint.
 *                  Nothing is ever hard-deleted; saved jobs / applications
 *                  keep working (they reference the kept record).
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/backfill-job-fingerprints.ts            # report only
 *   npx tsx --env-file=.env scripts/backfill-job-fingerprints.ts --apply
 *   npx tsx --env-file=.env scripts/backfill-job-fingerprints.ts --apply --deactivate
 */
import "dotenv/config";
import { Pool } from "pg";
import { buildCanonicalFingerprint, isBetterJobRecord } from "../src/lib/job-identity";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const DEACTIVATE = args.includes("--deactivate");

interface Row {
  id: string;
  company: string | null;
  title: string | null;
  location: string | null;
  type: string | null;
  jobType: string | null;
  applyUrl: string | null;
  sourceUrl: string | null;
  description: string | null;
  fetchedAt: Date | null;
  createdAt: Date | null;
  isActive: boolean;
  source: string | null;
  sourceCategory: string | null;
}

async function main() {
  console.log(`FINGERPRINT BACKFILL — mode: ${APPLY ? (DEACTIVATE ? "APPLY + DEACTIVATE" : "APPLY") : "DRY-RUN (report only)"}`);
  console.log("==========================================================");

  const { rows } = await pool.query<Row>(
    `SELECT id, company, title, location, "type"::text AS type, "jobType", "applyUrl", "sourceUrl", description,
            "fetchedAt", "createdAt", "isActive", source, "sourceCategory"::text AS "sourceCategory"
     FROM jobs ORDER BY "createdAt" ASC`
  );
  console.log(`Loaded ${rows.length} job rows.\n`);

  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const fp = buildCanonicalFingerprint({
      company: row.company,
      title: row.title,
      location: row.location,
      employmentType: row.type ?? row.jobType,
    });
    const list = groups.get(fp) ?? [];
    list.push(row);
    groups.set(fp, list);
  }

  const dupGroups = [...groups.entries()].filter(([, list]) => list.length > 1);
  const dupRows = dupGroups.reduce((acc, [, list]) => acc + list.length, 0);
  const unique = groups.size;
  const activeRows = rows.filter((r) => r.isActive).length;
  const activeDupGroups = dupGroups.filter(([, list]) => list.some((r) => r.isActive));

  // Active duplicates: for each group, count how many ACTIVE rows beyond the best.
  let activeDuplicatesToDeactivate = 0;
  for (const [, list] of dupGroups) {
    const actives = list.filter((r) => r.isActive);
    if (actives.length > 1) {
      const sorted = [...actives].sort((a, b) => (isBetterJobRecord(a, b) ? -1 : 1));
      activeDuplicatesToDeactivate += sorted.length - 1;
    }
  }

  console.log("REPORT");
  console.log("------");
  console.log(`Total rows:                  ${rows.length}`);
  console.log(`Active rows:                 ${activeRows}`);
  console.log(`Unique fingerprints:         ${unique}`);
  console.log(`Duplicate groups (size>1):   ${dupGroups.length}`);
  console.log(`Rows in duplicate groups:    ${dupRows}`);
  console.log(`Groups with >1 ACTIVE copy:  ${activeDupGroups.length}`);
  console.log(`ACTIVE duplicates to deactivate (keeping best): ${activeDuplicatesToDeactivate}`);

  console.log("\nTop 15 duplicate groups (by size):");
  console.table(
    dupGroups
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 15)
      .map(([fp, list]) => ({
        fingerprint: fp.slice(0, 12),
        rows: list.length,
        active: list.filter((r) => r.isActive).length,
        title: list[0].title?.slice(0, 50),
        company: list[0].company?.slice(0, 40),
        location: list[0].location?.slice(0, 40),
        sources: [...new Set(list.map((r) => r.source))].join(","),
      }))
  );

  if (!APPLY) {
    console.log("\nDry-run complete — no writes performed. Re-run with --apply (and --deactivate) to apply.");
    await pool.end();
    return;
  }

  console.log("\nApplying fingerprints to all rows...");
  // Compute all fingerprints in JS, then write with batched UNNEST updates
  // (per-row UPDATEs against a remote pooler are far too slow).
  const BATCH = 2000;
  const fpById = new Map<string, string>();
  for (const row of rows) {
    fpById.set(row.id, buildCanonicalFingerprint({
      company: row.company,
      title: row.title,
      location: row.location,
      employmentType: row.type ?? row.jobType,
    }));
  }
  let updated = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    const ids = batch.map((r) => r.id);
    const fps = batch.map((r) => fpById.get(r.id)!);
    await pool.query(
      `UPDATE jobs SET fingerprint = u.fp FROM (SELECT unnest($1::text[]) AS id, unnest($2::text[]) AS fp) u WHERE jobs.id = u.id`,
      [ids, fps]
    );
    updated += batch.length;
    console.log(`  fingerprint backfill: ${updated}/${rows.length}`);
  }

  if (DEACTIVATE) {
    console.log("\nSoft-deactivating duplicate ACTIVE rows (keeping best per fingerprint)...");
    let deactivated = 0;
    const plan: Array<{ keep: Row; drop: Row }> = [];
    for (const [, list] of groups) {
      const actives = list.filter((r) => r.isActive);
      if (actives.length <= 1) continue;
      const sorted = [...actives].sort((a, b) => (isBetterJobRecord(a, b) ? -1 : 1));
      const keep = sorted[0];
      for (const r of sorted.slice(1)) {
        plan.push({ keep, drop: r });
        console.log(`  DEACTIVATE ${r.id} (${r.title} @ ${r.company}) → keeping ${keep.id}`);
      }
    }

    // Remap user references (saved jobs / applications / user matches) from the
    // deactivated duplicate to the kept record. All three reference tables have
    // @@unique([userId, jobId]), so we use a temp mapping table + set-based SQL
    // on ONE connection to stay collision-safe and fast.
    const client = await pool.connect();
    try {
      await client.query(`CREATE TEMP TABLE job_dup_map (drop_id text PRIMARY KEY, keep_id text NOT NULL)`);
      const pairs: Array<[string, string]> = plan.map((p) => [p.drop.id, p.keep.id]);
      for (let i = 0; i < pairs.length; i += 10000) {
        const batch = pairs.slice(i, i + 10000);
        await client.query(
          `INSERT INTO job_dup_map (drop_id, keep_id) SELECT * FROM unnest($1::text[], $2::text[])`,
          [batch.map((p) => p[0]), batch.map((p) => p[1])]
        );
      }
      console.log(`  remap pairs loaded: ${pairs.length}`);

      for (const table of ["saved_jobs", "applications", "user_jobs"]) {
        // 1) Drop rows that collide with an existing ref to the kept job, or with
        //    a lower-id dup row mapping to the same keep (keeps the lowest id).
        const del = await client.query(
          `DELETE FROM ${table} s
           USING job_dup_map m
           WHERE s."jobId" = m.drop_id
             AND (
               EXISTS (SELECT 1 FROM ${table} s2 WHERE s2."userId" = s."userId" AND s2."jobId" = m.keep_id)
               OR
               EXISTS (SELECT 1 FROM ${table} s2 JOIN job_dup_map m2 ON s2."jobId" = m2.drop_id
                       WHERE s2."userId" = s."userId" AND m2.keep_id = m.keep_id AND s2.id < s.id)
             )`
        );
        // 2) Point survivors at the kept record.
        const upd = await client.query(
          `UPDATE ${table} s SET "jobId" = m.keep_id
           FROM job_dup_map m WHERE s."jobId" = m.drop_id`
        );
        console.log(`  ${table}: deleted ${del.rowCount}, remapped ${upd.rowCount}`);
      }
    } finally {
      client.release();
    }

    const toDeactivate = plan.map((p) => p.drop.id);
    for (let i = 0; i < toDeactivate.length; i += BATCH) {
      const batch = toDeactivate.slice(i, i + BATCH);
      const res = await pool.query(`UPDATE jobs SET "isActive" = false WHERE id = ANY($1)`, [batch]);
      deactivated += res.rowCount ?? 0;
      console.log(`  deactivated: ${deactivated}/${toDeactivate.length}`);
    }
    console.log(`\nTotal deactivated: ${deactivated} (references remapped to kept records)`);
  }

  console.log("\nDone.");
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
