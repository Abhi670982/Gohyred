/**
 * ============================================================================
 *  DISABLED — DO NOT RUN. SUPERSEDED.
 * ============================================================================
 * This script was executed against production on 2026-09-26. It performed an
 * UNGUARDED `deleteMany({ where: { isActive: false } })`, which is unsafe:
 *
 *   jobs is the parent of three ON DELETE CASCADE foreign keys —
 *     saved_jobs   -> every user's bookmark
 *     applications -> every user's application record and status
 *     user_jobs    -> every user's personal match result and match score
 *
 * So the blanket predicate silently and permanently destroys user data for
 * anyone who saved, applied to, or matched a soft-closed job. `isActive=false`
 * is a freshness flag, not a "nobody cares about this row" flag.
 *
 * Use the guarded replacement instead, which excludes every CASCADE-backed
 * relation, defaults to dry-run, and reports orphan-only impact:
 *
 *   npx tsx --env-file=.env scripts/maintenance/purge-inactive-jobs.ts
 *   npx tsx --env-file=.env scripts/maintenance/purge-inactive-jobs.ts --execute --yes
 *
 * Kept only as a record of what ran. The guard below is intentionally a hard
 * exit so the file cannot be re-run by accident.
 * ============================================================================
 */
import dotenv from "dotenv";
import { prisma } from "./src/lib/prisma";

dotenv.config({ path: ".env" });

console.error(
  "delete_inactive_jobs.ts is DISABLED: its unguarded deleteMany() cascades away\n" +
    "user saved_jobs / applications / user_jobs. Use the guarded replacement:\n" +
    "  npx tsx --env-file=.env scripts/maintenance/purge-inactive-jobs.ts --execute --yes"
);
process.exit(1);

async function main() {
  console.log("Starting deletion process...");

  // Pre-delete counts
  const activeCountBefore = await prisma.job.count({
    where: { isActive: true }
  });
  const inactiveCountBefore = await prisma.job.count({
    where: { isActive: false }
  });

  console.log(`Pre-delete - Active Jobs: ${activeCountBefore}`);
  console.log(`Pre-delete - Inactive Jobs: ${inactiveCountBefore}`);

  if (inactiveCountBefore === 0) {
    console.log("No inactive jobs to delete. Exiting.");
    return;
  }

  console.log("Executing deleteMany for isActive: false...");
  
  // Single bounded database-side delete
  const deleteResult = await prisma.job.deleteMany({
    where: { isActive: false }
  });

  console.log(`Delete operation completed. Deleted count: ${deleteResult.count}`);

  // Post-delete counts
  const activeCountAfter = await prisma.job.count({
    where: { isActive: true }
  });
  const inactiveCountAfter = await prisma.job.count({
    where: { isActive: false }
  });

  console.log(`Post-delete - Active Jobs: ${activeCountAfter}`);
  console.log(`Post-delete - Inactive Jobs: ${inactiveCountAfter}`);
  
  if (activeCountAfter < activeCountBefore) {
    console.error("CRITICAL ERROR: Active jobs were somehow deleted!");
  } else if (activeCountAfter > activeCountBefore) {
    console.log("Note: Active jobs increased (maybe new jobs were inserted during deletion).");
  } else {
    console.log("Success: Active job count is exactly the same as before.");
  }
}

main()
  .catch(e => {
    console.error("Error during deletion:", e);
    process.exit(1);
  })
  .finally(async () => {
    process.exit(0);
  });
