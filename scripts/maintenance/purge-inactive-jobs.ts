/**
 * Guarded inactive-job cleanup for the `jobs` table.
 *
 * SAFETY MODEL (read this before running anything)
 * ------------------------------------------------
 * `jobs` is the parent of five foreign keys. Three of them CASCADE:
 *
 *   saved_jobs     ON DELETE CASCADE   -> destroys every user's bookmark
 *   applications   ON DELETE CASCADE   -> destroys application history/status
 *   user_jobs      ON DELETE CASCADE   -> destroys every user's match result
 *   activities     ON DELETE SET NULL
 *   reports        ON DELETE SET NULL
 *
 * A bare `prisma.job.deleteMany({ where: { isActive: false } })` is therefore
 * UNACCEPTABLE: it silently and permanently deletes user data for every user
 * who ever saved, applied to, or matched a soft-closed job.
 *
 * This script therefore:
 *   1. runs in DRY-RUN mode unless `--execute` is passed;
 *   2. requires an explicit `--yes` on top of `--execute` to write;
 *   3. always excludes any job referenced by saved_jobs / applications /
 *      user_jobs (the CASCADE tables);
 *   4. reports orphan-only impact (shared_job_links, user_job_visit_logs) and
 *      requires `--allow-orphans` to proceed when such rows exist;
 *   5. deletes in bounded batches inside a transaction and re-counts after.
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/maintenance/purge-inactive-jobs.ts
 *   npx tsx --env-file=.env scripts/maintenance/purge-inactive-jobs.ts --execute --yes
 *   npx tsx --env-file=.env scripts/maintenance/purge-inactive-jobs.ts --execute --yes --allow-orphans
 *
 * Options:
 *   --batch <n>     rows per DELETE (default 500)
 *   --max <n>       safety cap on total rows deleted (default 10000)
 */
import { prisma } from "../../src/lib/prisma";
import { JobSourceCategory } from "@prisma/client";

const argv = process.argv.slice(2);
const has = (f: string) => argv.includes(f);
const num = (f: string, d: number) => {
  const i = argv.indexOf(f);
  return i >= 0 && argv[i + 1] ? Number(argv[i + 1]) : d;
};

const EXECUTE = has("--execute");
const CONFIRM = has("--yes");
const ALLOW_ORPHANS = has("--allow-orphans");
const BATCH = num("--batch", 500);
const MAX = num("--max", 10_000);

/**
 * The canonical "safe to purge" predicate.
 *
 * `isActive: false` alone is the soft-close flag written by
 * `markExpiredJobsInactive()` (src/lib/job-freshness.ts:109) and by crawler
 * reconciliation (src/lib/job-reconciliation.ts). It is NOT a deletion-safe
 * signal, so the three CASCADE-backed relations are always excluded.
 */
const SAFE_PURGE_WHERE = {
  isActive: false,
  savedJobs: { none: {} },
  applications: { none: {} },
  userJobs: { none: {} },
} as const;

/** Only orphaning remains for these (no FK, so rows survive but dangle). */
const ORPHAN_RELATIONS = [
  { table: "shared_job_links", column: "jobId" },
  { table: "user_job_visit_logs", column: "jobId" },
] as const;

const mb = (b: number) => (b / 1048576).toFixed(2);

async function countOrphans(ids: string[]): Promise<Record<string, number>> {
  if (ids.length === 0) return {};
  const out: Record<string, number> = {};
  for (const rel of ORPHAN_RELATIONS) {
    try {
      const r = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
        `SELECT count(*)::bigint AS n FROM "${rel.table}" t
         WHERE t."${rel.column}" = ANY($1::text[])`,
        [ids]
      );
      out[rel.table] = Number(r[0]?.n ?? 0);
    } catch {
      out[rel.table] = -1; // table absent
    }
  }
  return out;
}

async function main() {
  console.log("=".repeat(72));
  console.log("GUARDED INACTIVE JOB PURGE");
  console.log(`mode: ${EXECUTE ? (CONFIRM ? "*** EXECUTE ***" : "DRY-RUN (--yes missing)") : "DRY-RUN"}`);
  console.log(`batch=${BATCH} max=${MAX} allowOrphans=${ALLOW_ORPHANS}`);
  console.log("=".repeat(72));

  // ---- BEFORE counts -------------------------------------------------------
  const totalBefore = await prisma.job.count();
  const activeBefore = await prisma.job.count({ where: { isActive: true } });
  const inactiveAll = await prisma.job.count({ where: { isActive: false } });
  const purgeable = await prisma.job.count({ where: SAFE_PURGE_WHERE });

  console.log(`\n[BEFORE] total=${totalBefore} active=${activeBefore}`);
  console.log(`[BEFORE] inactive (isActive=false) = ${inactiveAll}`);
  console.log(`[BEFORE] inactive WITH user data (will be SKIPPED) = ${inactiveAll - purgeable}`);
  console.log(`[BEFORE] inactive purgeable (no savedJobs/applications/userJobs) = ${purgeable}`);

  if (purgeable === 0) {
    console.log("\nNothing to purge. Exiting without writing.");
    return;
  }

  if (purgeable > MAX) {
    console.error(
      `\nABORT: ${purgeable} purgeable rows exceeds --max ${MAX}. ` +
        `Raise --max deliberately or investigate before proceeding.`
    );
    process.exitCode = 1;
    return;
  }

  // ---- Breakdown so the operator can eyeball the target set ---------------
  const bySource = await prisma.job.groupBy({
    by: ["source"],
    where: SAFE_PURGE_WHERE,
    _count: { _all: true },
    orderBy: { _count: { source: "desc" } },
  });
  console.log("\n[BREAKDOWN] purgeable by source:");
  for (const g of bySource) console.log(`   ${String(g.source ?? "(null)").padEnd(24)} ${g._count._all}`);

  const byCategory = await prisma.job.groupBy({
    by: ["sourceCategory"],
    where: SAFE_PURGE_WHERE,
    _count: { _all: true },
    orderBy: { _count: { sourceCategory: "desc" } },
  });
  console.log("[BREAKDOWN] purgeable by sourceCategory:");
  for (const g of byCategory) {
    console.log(`   ${String(g.sourceCategory ?? "(null)").padEnd(24)} ${g._count._all}`);
  }

  // ---- Reclaimable bytes (what this actually buys) ------------------------
  const bytes = await prisma.$queryRawUnsafe<{ b: bigint }[]>(
    `SELECT COALESCE(sum(pg_column_size(description)),0)::bigint AS b
     FROM jobs WHERE NOT "isActive"
       AND NOT EXISTS (SELECT 1 FROM saved_jobs   x WHERE x."jobId" = jobs.id)
       AND NOT EXISTS (SELECT 1 FROM applications x WHERE x."jobId"  = jobs.id)
       AND NOT EXISTS (SELECT 1 FROM user_jobs    x WHERE x."jobId" = jobs.id)`
  );
  console.log(`\n[STORAGE] reclaimable description bytes in target = ${mb(Number(bytes[0]?.b ?? 0))} MB`);
  console.log(
    "[STORAGE] NOTE: deleting rows does NOT shrink the database file.\n" +
      "         TOAST/heap space becomes reusable but is only returned to the\n" +
      "         filesystem by a table rewrite (VACUUM FULL / pg_repack), which\n" +
      "         takes an ACCESS EXCLUSIVE lock. Out of scope for this script."
  );

  // ---- Orphan guard --------------------------------------------------------
  const ids = (
    await prisma.job.findMany({ where: SAFE_PURGE_WHERE, select: { id: true }, take: MAX })
  ).map((r) => r.id);
  const orphans = await countOrphans(ids);
  const orphanTotal = Object.values(orphans).reduce((a, b) => (b > 0 ? a + b : a), 0);
  console.log(`\n[ORPHANS] rows that would be left dangling: ${JSON.stringify(orphans)} (total ${orphanTotal})`);
  if (orphanTotal > 0 && !ALLOW_ORPHANS) {
    console.log(
      "\nABORT: target set has orphan-only dependants (shared links / visit logs).\n" +
        "       Re-run with --allow-orphans to accept losing them."
    );
    process.exitCode = 1;
    return;
  }

  if (!EXECUTE) {
    console.log("\nDRY-RUN complete. No rows deleted. Pass --execute --yes to write.");
    return;
  }
  if (!CONFIRM) {
    console.error("\nABORT: --execute requires --yes as an explicit second confirmation.");
    process.exitCode = 1;
    return;
  }

  // ---- DELETE in bounded batches inside one transaction -------------------
  console.log(`\nTargeting ${ids.length} rows for deletion.`);
  const deleted = await prisma.$transaction(async (tx) => {
    let total = 0;
    for (let i = 0; i < ids.length; i += BATCH) {
      const slice = ids.slice(i, i + BATCH);
      const r = await tx.job.deleteMany({ where: { id: { in: slice } } });
      total += r.count;
      console.log(`   batch ${Math.floor(i / BATCH) + 1}: ${r.count} deleted (running total ${total})`);
    }
    return total;
  });
  console.log(`\n[DONE] rows deleted = ${deleted}`);

  // ---- AFTER verification --------------------------------------------------
  const totalAfter = await prisma.job.count();
  const activeAfter = await prisma.job.count({ where: { isActive: true } });
  const inactiveAfter = await prisma.job.count({ where: { isActive: false } });

  console.log(`\n[AFTER] total=${totalAfter} active=${activeAfter} inactive=${inactiveAfter}`);
  console.log(`[CHECK] targeted=${ids.length} deleted=${deleted} match=${ids.length === deleted}`);

  if (activeAfter !== activeBefore) {
    console.error(
      `[FATAL] active count changed: ${activeBefore} -> ${activeAfter}. ` +
        `This must never happen; investigate immediately.`
    );
    process.exitCode = 1;
  } else {
    console.log("[CHECK] active job count UNCHANGED — no active job was deleted.");
  }
  console.log(
    `[CHECK] inactive remaining ${inactiveAfter} = the ${inactiveAll - purgeable} rows that carry user data (correctly preserved).`
  );
}

main()
  .catch((e) => {
    console.error("purge-inactive-jobs failed:", e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

// Keep the enum import meaningful for readers of the breakdown output.
void JobSourceCategory;
