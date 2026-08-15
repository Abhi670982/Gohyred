import "dotenv/config";
import { Pool } from "pg";
import { buildJobIdentity } from "../src/lib/job-identity";

/**
 * BACKFILL: deterministic identity columns (sourceJobKey, canonicalUrlKey,
 * fingerprint) for EXISTING Job rows — including legacy rows (e.g. the 270
 * pre-identity-refactor LinkedIn jobs) that were inserted without identity.
 *
 * Safe + idempotent:
 *   - Only writes columns that are currently NULL — never clobbers an existing
 *     identity value, so re-running after a partial run is a no-op for covered
 *     rows.
 *   - Uses the exact same function the crawler uses (buildJobIdentity), so the
 *     backfilled keys are byte-identical to what findExistingJob() computes on
 *     the next crawl.
 *   - fingerprint is written to at most ONE active row per fingerprint group
 *     (the deterministic keeper: earliest createdAt, then lowest id) because
 *     the partial unique index `jobs_active_fingerprint_key` rejects a second
 *     ACTIVE row with the same fingerprint. Colliding rows (or rows whose
 *     fingerprint is already held by another active row) are SKIPPED and
 *     reported — they need a dedup/cleanup pass (which deactivates/merges)
 *     before they can be fingerprinted.
 *   - sourceJobKey / canonicalUrlKey have NO unique index yet, so every missing
 *     value is written (resulting duplicates are possible and reported).
 *
 * This script NEVER deletes, deactivates, or merges any job.
 *
 *   npx tsx scripts/backfill-job-identity.ts                 # dry-run (default)
 *   npx tsx scripts/backfill-job-identity.ts --apply         # write to DB
 *   npx tsx scripts/backfill-job-identity.ts --apply --only=linkedin
 */

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

const APPLY = process.argv.includes("--apply");
const onlySource = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1] || null;

interface Row {
  id: string;
  source: string | null;
  sourceId: string | null;
  applyUrl: string | null;
  sourceUrl: string | null;
  company: string | null;
  title: string | null;
  location: string | null;
  jobType: string | null;
  type: string | null;
  createdAt: Date | null;
  isActive: boolean;
  sourceJobKey: string | null;
  canonicalUrlKey: string | null;
  fingerprint: string | null;
}

async function main() {
  console.log(`IDENTITY BACKFILL — mode: ${APPLY ? "APPLY (writes)" : "DRY-RUN (no writes)"}${onlySource ? ` — source=${onlySource}` : ""}`);
  console.log("==========================================================");

  const where = onlySource ? `WHERE source = $1 AND (fingerprint IS NULL OR "sourceJobKey" IS NULL OR "canonicalUrlKey" IS NULL)` : `WHERE fingerprint IS NULL OR "sourceJobKey" IS NULL OR "canonicalUrlKey" IS NULL`;
  const params: any[] = onlySource ? [onlySource] : [];

  const { rows } = await pool.query<Row>(
    `SELECT id, source, "sourceId", "applyUrl", "sourceUrl", company, title, location,
            "jobType"::text AS "jobType", "type"::text AS "type", "createdAt", "isActive",
            "sourceJobKey", "canonicalUrlKey", fingerprint
     FROM jobs ${where} ORDER BY "createdAt" ASC, id ASC`,
    params
  );
  console.log(`Rows missing ≥1 identity column: ${rows.length}\n`);

  if (rows.length === 0) {
    console.log("Nothing to do — every active/inactive row already has full identity.");
    await pool.end();
    return;
  }

  // Build the write plan.
  const keyUpdates: Array<{ id: string; sourceJobKey: string | null; canonicalUrlKey: string | null }> = [];
  const fpUpdates: Array<{ id: string; fingerprint: string }> = [];
  const skippedFp: Array<{ id: string; reason: string }> = [];

  // Fingerprints already held by an ACTIVE row OUTSIDE this batch (the partial
  // unique index enforcement we must mirror in memory before writing).
  const heldFingerprints = new Set<string>(
    (await pool.query(`SELECT DISTINCT fingerprint FROM jobs WHERE "isActive" AND fingerprint IS NOT NULL`)).rows.map((r) => r.fingerprint)
  );

  // Deterministic keeper per would-be fingerprint group among rows missing it:
  // earliest createdAt, then lowest id.
  const fpGroups = new Map<string, Row[]>();
  const keeperOf = new Map<string, string>(); // rowId -> group fingerprint
  for (const r of rows) {
    if (r.fingerprint !== null) continue; // only rows missing fingerprint are candidates
    const fp = buildJobIdentity(rowIdentityInput(r)).fingerprint;
    const list = fpGroups.get(fp) || [];
    list.push(r);
    fpGroups.set(fp, list);
  }
  for (const [fp, list] of fpGroups) {
    const keeper = [...list].sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      if (ta !== tb) return ta - tb;
      return a.id.localeCompare(b.id);
    })[0];
    keeperOf.set(keeper.id, fp);
  }

  for (const r of rows) {
    const identity = buildJobIdentity(rowIdentityInput(r));

    // LEVEL-1 / LEVEL-2 — no unique index; write whenever missing and computable.
    const wantKey = r.sourceJobKey === null ? (identity.sourceJobKey ?? null) : null;
    const wantUrl = r.canonicalUrlKey === null ? (identity.canonicalUrlKey ?? null) : null;
    if (wantKey !== null || wantUrl !== null) {
      keyUpdates.push({ id: r.id, sourceJobKey: wantKey, canonicalUrlKey: wantUrl });
    }

    // LEVEL-3 — keeper-only (partial unique index on ACTIVE fingerprints).
    if (r.fingerprint === null) {
      const fp = identity.fingerprint;
      const isKeeper = keeperOf.get(r.id) === fp;
      const heldExternally = heldFingerprints.has(fp);
      if (isKeeper && !heldExternally) {
        fpUpdates.push({ id: r.id, fingerprint: fp });
        heldFingerprints.add(fp); // keepers within this batch never collide with each other
      } else if (heldExternally) {
        skippedFp.push({ id: r.id, reason: `fingerprint already held by another ACTIVE row` });
      } else {
        skippedFp.push({ id: r.id, reason: `fingerprint collides within legacy group (keeper ${[...fpGroups.entries()].find(([, l]) => l.some((x) => x.id === r.id))?.[1].find((x) => keeperOf.get(x.id) === fp)?.id} holds it) — requires dedup/cleanup pass` });
      }
    }
  }

  // Report.
  const keyCount = keyUpdates.length;
  const fpCount = fpUpdates.length;
  const skippedCount = skippedFp.length;
  console.log("PLAN");
  console.log("----");
  console.log(`  sourceJobKey / canonicalUrlKey writes : ${keyCount}`);
  console.log(`  fingerprint writes (keeper only)      : ${fpCount}`);
  console.log(`  fingerprint SKIPPED (index-blocked)   : ${skippedCount}`);
  if (skippedCount > 0) {
    const reasons = new Map<string, number>();
    for (const s of skippedFp) reasons.set(s.reason, (reasons.get(s.reason) || 0) + 1);
    for (const [reason, n] of reasons) console.log(`      - ${n} rows: ${reason}`);
    console.log(`    → these rows keep fingerprint = NULL until a dedup/cleanup pass deactivates/merges the duplicates.`);
  }

  if (!APPLY) {
    console.log("\nDry-run complete — no writes performed. Re-run with --apply to write.");
    await pool.end();
    return;
  }

  // Apply: batched writes (only the columns each row actually needs).
  console.log("\nApplying...");
  if (keyCount > 0) {
    const ids = keyUpdates.map((u) => u.id);
    const keys = keyUpdates.map((u) => u.sourceJobKey);
    const urls = keyUpdates.map((u) => u.canonicalUrlKey);
    const res = await pool.query(
      `UPDATE jobs SET "sourceJobKey" = COALESCE(u.k, jobs."sourceJobKey"),
                       "canonicalUrlKey" = COALESCE(u.u, jobs."canonicalUrlKey"),
                       "updatedAt" = "updatedAt"
       FROM (SELECT unnest($1::text[]) AS id, unnest($2::text[]) AS k, unnest($3::text[]) AS u) u
       WHERE jobs.id = u.id`,
      [ids, keys, urls]
    );
    console.log(`  sourceJobKey/canonicalUrlKey rows written: ${res.rowCount}`);
  }
  if (fpCount > 0) {
    const ids = fpUpdates.map((u) => u.id);
    const fps = fpUpdates.map((u) => u.fingerprint);
    const res = await pool.query(
      `UPDATE jobs SET fingerprint = u.fp, "updatedAt" = "updatedAt"
       FROM (SELECT unnest($1::text[]) AS id, unnest($2::text[]) AS fp) u
       WHERE jobs.id = u.id`,
      [ids, fps]
    );
    console.log(`  fingerprint rows written: ${res.rowCount}`);
  }

  // Post-run coverage.
  const cov = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE "sourceJobKey" IS NULL)::int AS null_key,
            count(*) FILTER (WHERE "canonicalUrlKey" IS NULL)::int AS null_url,
            count(*) FILTER (WHERE fingerprint IS NULL)::int AS null_fp
     FROM jobs`
  );
  console.log("\nCoverage after backfill:", JSON.stringify(cov.rows[0]));
  await pool.end();
}

/** Map a DB row to the crawler's buildJobIdentity input shape. */
function rowIdentityInput(r: Row) {
  return {
    source: r.source,
    sourceJobId: r.sourceId,
    sourceUrl: r.sourceUrl,
    applyUrl: r.applyUrl,
    company: r.company,
    title: r.title,
    location: r.location,
    employmentType: r.jobType ?? r.type,
    type: r.type,
  };
}

main().catch((e) => { console.error(e); process.exit(1); });
