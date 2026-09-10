/**
 * Backfill Script: Startup Radar Optimization
 *
 * Populates:
 *   1. Job.normalizedCompany — lowercase, trimmed company name for indexed matching
 *   2. Startup.activeJobCount — precomputed count of active jobs per startup
 *
 * Safe to run multiple times (idempotent).
 * Does NOT modify existing job/startup data beyond the new fields.
 *
 * Usage:
 *   npx tsx scripts/backfill-startup-radar.ts
 */

import { prisma } from "../src/lib/prisma";
import { getActiveJobWhereClause } from "../src/lib/job-freshness";

const BATCH_SIZE = 500;

function normalizeCompanyName(raw: string): string {
  return raw.toLowerCase().trim();
}

async function backfillNormalizedCompany(): Promise<number> {
  console.log("[Backfill] Phase 1: Populating Job.normalizedCompany...");
  let updated = 0;

  while (true) {
    const jobs = await prisma.job.findMany({
      where: { normalizedCompany: null },
      take: BATCH_SIZE,
      select: { id: true, company: true },
    });

    if (jobs.length === 0) break;

    for (const job of jobs) {
      const nc = normalizeCompanyName(job.company);
      if (nc) {
        await prisma.job.update({
          where: { id: job.id },
          data: { normalizedCompany: nc },
        });
        updated++;
      }
    }

    console.log(`  ...processed ${updated} jobs so far`);
  }

  console.log(`[Backfill] Phase 1 complete: ${updated} jobs updated`);
  return updated;
}

async function backfillActiveJobCount(): Promise<number> {
  console.log("[Backfill] Phase 2: Computing Startup.activeJobCount...");
  const activeJobClause = getActiveJobWhereClause();

  // Get all active jobs grouped by normalizedCompany
  const activeJobs = await prisma.job.findMany({
    where: activeJobClause,
    select: { normalizedCompany: true },
  });

  const jobCountByCompany = new Map<string, number>();
  for (const job of activeJobs) {
    const key = job.normalizedCompany || "";
    if (key) {
      jobCountByCompany.set(key, (jobCountByCompany.get(key) || 0) + 1);
    }
  }

  console.log(`  ...found ${activeJobs.length} active jobs across ${jobCountByCompany.size} unique companies`);

  // Update all startups
  let updated = 0;
  let offset = 0;

  while (true) {
    const startups = await prisma.startup.findMany({
      take: BATCH_SIZE,
      skip: offset,
      select: { id: true, name: true },
    });

    if (startups.length === 0) break;

    for (const startup of startups) {
      const nc = normalizeCompanyName(startup.name);
      const count = jobCountByCompany.get(nc) || 0;
      await prisma.startup.update({
        where: { id: startup.id },
        data: { activeJobCount: count },
      });
      updated++;
    }

    offset += startups.length;
    console.log(`  ...processed ${updated} startups so far`);
  }

  console.log(`[Backfill] Phase 2 complete: ${updated} startups updated`);
  return updated;
}

async function main() {
  console.log("=== Startup Radar Backfill ===\n");

  const jobsUpdated = await backfillNormalizedCompany();
  const startupsUpdated = await backfillActiveJobCount();

  console.log(`\n=== Backfill Complete ===`);
  console.log(`Jobs normalized: ${jobsUpdated}`);
  console.log(`Startups updated: ${startupsUpdated}`);

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("[Backfill] Fatal error:", err);
  process.exit(1);
});
