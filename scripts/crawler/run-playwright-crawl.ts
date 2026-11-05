#!/usr/bin/env ts-node
import "dotenv/config";
/**
 * Playwright Crawler Runner
 *
 * Standalone script to run the Playwright-based job fetcher.
 * Usage:
 *   npx tsx scripts/crawler/run-playwright-crawl.ts --query "react developer" --location "Bangalore"
 *   npx tsx scripts/crawler/run-playwright-crawl.ts --sources naukri,foundit
 *   npx tsx scripts/crawler/run-playwright-crawl.ts --all
 */

import { crawlPlaywrightJobs } from '@/lib/playwright-crawler';
import { persistPlaywrightJobs } from '@/lib/playwright-crawler/persistence-bridge';
import type { PlaywrightSource } from '@/lib/playwright-crawler/core/types';

// Parse CLI arguments
const args = process.argv.slice(2);

function getArg(name: string, fallback: string): string {
  const idx = args.findIndex((a) => a.startsWith(`--${name}`));
  if (idx === -1) return fallback;
  if (args[idx].includes("=")) return args[idx].split("=")[1];
  return args[idx + 1] || fallback;
}

const isWrite = args.includes("--write") || args.includes("--no-dry-run");
const isDryRun = !isWrite;
const query = getArg("query", "software engineer");
const location = getArg("location", "India");
const country = getArg("country", "IN");
const maxPages = parseInt(getArg("max-pages", "3"), 10);
const sourcesStr = getArg("sources", "");
const runAll = args.includes("--all");

async function main() {
  console.log("============================================================");
  console.log("=== GOHYRED PLAYWRIGHT CRAWLER RUNNER ===");
  console.log(
    `=== Mode: ${isDryRun ? "DRY-RUN (no DB writes)" : "PRODUCTION (DB write)"} ===`
  );
  console.log("============================================================");

  // Validate DB connection before expensive crawl
  if (!isDryRun) {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      console.error("[DB] ERROR: DATABASE_URL is not configured.");
      console.error("[DB] Crawler stopped before fetching jobs.");
      process.exit(1);
    }
    console.log("[DB] Database configuration detected.");
    try {
      const { prisma } = await import("@/lib/prisma");
      await prisma.$queryRaw`SELECT 1`;
      console.log("[DB] Database connection successful.");
    } catch (err: any) {
      console.error(`[DB] ERROR: Database connection failed: ${err.message}`);
      console.error("[DB] Crawler stopped before fetching jobs.");
      process.exit(1);
    }
  }

  let sources: PlaywrightSource[] | undefined;
  if (runAll) {
    sources = ["naukri", "foundit", "internshala", "wellfound", "glassdoor"];
  } else if (sourcesStr) {
    sources = sourcesStr
      .split(",")
      .map((s) => s.trim()) as PlaywrightSource[];
  }

  const result = await crawlPlaywrightJobs({
    query,
    location,
    country,
    maxPages,
    sources,
  });

  if (isDryRun) {
    console.log("\n[DRY RUN] No database writes performed.");
    console.log(`[DRY RUN] Would persist ${result.deduplicatedJobs.length} unique jobs.`);
    for (const job of result.deduplicatedJobs.slice(0, 5)) {
      console.log(`  - ${job.title} @ ${job.company} (${job.source})`);
    }
    if (result.deduplicatedJobs.length > 5) {
      console.log(`  ... and ${result.deduplicatedJobs.length - 5} more`);
    }
  } else {
    // Persist through existing normalization/dedup pipeline
    console.log(
      `\n[PERSIST] Persisting ${result.deduplicatedJobs.length} jobs to database...`
    );
    const metrics = await persistPlaywrightJobs(result.deduplicatedJobs);

    console.log("\n============================================================");
    console.log("=== PERSISTENCE REPORT ===");
    console.log(`Jobs discovered: ${metrics.jobsDiscovered}`);
    console.log(`Jobs inserted:    ${metrics.jobsInserted}`);
    console.log(`Jobs updated:     ${metrics.jobsUpdated}`);
    console.log(`Duplicates:       ${metrics.duplicatesSkipped}`);
    console.log(`Skipped (known):  ${metrics.jobsSkippedKnown}`);
    console.log(`Expired:          ${metrics.expiredJobsDeactivated}`);
    console.log(`Dateless:         ${metrics.datelessJobs}`);
    console.log("============================================================");
  }

  // Print provider stats
  console.log("\n=== PROVIDER STATS ===");
  for (const stats of result.providerStats) {
    console.log(
      `  ${stats.source}: ${stats.status} | raw=${stats.rawJobs} valid=${stats.validJobs} | ${stats.durationMs}ms`
    );
    if (stats.errorMessage) {
      console.log(`    Error: ${stats.errorMessage}`);
    }
  }
}

main().catch((err) => {
  console.error("[FATAL]:", err);
  process.exit(1);
});
