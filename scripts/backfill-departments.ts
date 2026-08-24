/**
 * Backfill Department Classification for Existing Jobs & Profiles
 *
 * Reads records from the database in small batches, classifies each one,
 * and updates only those where department is NULL.
 *
 * Usage:
 *   npx tsx scripts/backfill-departments.ts
 *
 * Safe to run multiple times — only updates records where department is NULL.
 * Does not delete or modify any other fields.
 * Uses cursor-based pagination to avoid skipping records.
 * Limits concurrent DB connections to avoid overwhelming the database.
 */

import { prisma } from "../src/lib/prisma";
import { classifyJobDepartment, classifyUserDepartment } from "../src/lib/departments";

const BATCH_SIZE = 200;
const MAX_CONCURRENT_UPDATES = 20;

/**
 * Process items in chunks to limit concurrency.
 */
async function processBatch<T>(
  items: T[],
  fn: (item: T) => Promise<void>,
  concurrency: number
): Promise<void> {
  for (let i = 0; i < items.length; i += concurrency) {
    const chunk = items.slice(i, i + concurrency);
    await Promise.all(chunk.map(fn));
  }
}

// ─── Job Backfill ─────────────────────────────────────────────────────────────

async function backfillJobs() {
  console.log("[Backfill] Starting department backfill for jobs...");

  const totalCount = await prisma.job.count({
    where: { isActive: true, department: null },
  });
  console.log(`[Backfill] Found ${totalCount} active jobs without department.`);

  if (totalCount === 0) {
    console.log("[Backfill] All jobs already classified. Skipping.");
    return { updated: 0, skipped: 0 };
  }

  let updated = 0;
  let skipped = 0;
  let lastId = "";

  // Cursor-based pagination: always fetch next batch from where we left off
  while (true) {
    const jobs = await prisma.job.findMany({
      where: { isActive: true, department: null },
      select: { id: true, title: true, skills: true, category: true },
      orderBy: [{ id: "asc" }],
      take: BATCH_SIZE,
      ...(lastId ? { cursor: { id: lastId }, skip: 1 } : {}),
    });

    if (jobs.length === 0) break;

    const updates: Array<{ id: string; department: string }> = [];
    for (const job of jobs) {
      const dept = classifyJobDepartment(job.title, job.skills, job.category);
      if (dept) {
        updates.push({ id: job.id, department: dept });
        updated++;
      } else {
        skipped++;
      }
    }

    // Batch update with limited concurrency
    await processBatch(
      updates,
      (u) => (prisma as any).job.update({ where: { id: u.id }, data: { department: u.department } }) as Promise<void>,
      MAX_CONCURRENT_UPDATES
    );

    lastId = jobs[jobs.length - 1].id;
    console.log(`[Backfill] Jobs: updated=${updated}, skipped=${skipped}, lastId=${lastId}`);
  }

  console.log(`[Backfill] Jobs complete. Updated: ${updated}, Skipped: ${skipped}`);
  return { updated, skipped };
}

// ─── Profile Backfill ─────────────────────────────────────────────────────────

async function backfillProfiles() {
  console.log("\n[Backfill] Starting department backfill for user profiles...");

  const userCount = await prisma.profile.count({
    where: { department: null },
  });
  console.log(`[Backfill] Found ${userCount} profiles without department.`);

  if (userCount === 0) {
    console.log("[Backfill] All profiles already classified. Skipping.");
    return { updated: 0, skipped: 0 };
  }

  let updated = 0;
  let skipped = 0;
  let lastId = "";

  while (true) {
    const profiles = await prisma.profile.findMany({
      where: { department: null },
      select: { id: true, resumeCategory: true, skills: { select: { name: true } } },
      orderBy: [{ id: "asc" }],
      take: BATCH_SIZE,
      ...(lastId ? { cursor: { id: lastId }, skip: 1 } : {}),
    });

    if (profiles.length === 0) break;

    const updates: Array<{ id: string; department: string }> = [];
    for (const profile of profiles) {
      const skillNames = profile.skills.map((s) => s.name);
      const dept = classifyUserDepartment(profile.resumeCategory, skillNames);
      if (dept) {
        updates.push({ id: profile.id, department: dept });
        updated++;
      } else {
        skipped++;
      }
    }

    await processBatch(
      updates,
      (u) => (prisma as any).profile.update({ where: { id: u.id }, data: { department: u.department } }) as Promise<void>,
      MAX_CONCURRENT_UPDATES
    );

    lastId = profiles[profiles.length - 1].id;
    console.log(`[Backfill] Profiles: updated=${updated}, skipped=${skipped}, lastId=${lastId}`);
  }

  console.log(`[Backfill] Profiles complete. Updated: ${updated}, Skipped: ${skipped}`);
  return { updated, skipped };
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log("═══════════════════════════════════════════════════════");
  console.log("  Department Backfill Script");
  console.log("═══════════════════════════════════════════════════════\n");

  const jobResult = await backfillJobs();
  const profileResult = await backfillProfiles();

  // Summary
  console.log("\n═══════════════════════════════════════════════════════");
  console.log("  Backfill Summary");
  console.log("═══════════════════════════════════════════════════════");
  console.log(`  Jobs:     ${jobResult.updated} classified, ${jobResult.skipped} unclassifiable`);
  console.log(`  Profiles: ${profileResult.updated} classified, ${profileResult.skipped} unclassifiable`);

  // Verify remaining NULLs
  const nullJobs = await prisma.job.count({ where: { isActive: true, department: null } });
  const nullProfiles = await prisma.profile.count({ where: { department: null } });
  console.log(`\n  Remaining NULL jobs:     ${nullJobs}`);
  console.log(`  Remaining NULL profiles: ${nullProfiles}`);
  console.log("═══════════════════════════════════════════════════════\n");

  // Note: project prisma client uses a connection pool — no explicit disconnect needed
}

main().catch((err) => {
  console.error("[Backfill] Fatal error:", err);
  process.exit(1);
});
