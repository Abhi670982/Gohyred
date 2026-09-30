#!/usr/bin/env tsx
/**
 * Startup Radar — Add Real Locations for Currently Hiring Delhi NCR Startups
 *
 * Command-line tool to discover, verify, and store real physical address, latitude,
 * and longitude for startups that currently have active/open hiring roles in Delhi NCR.
 *
 * Usage:
 *   # Dry-run analysis (no writes, no external requests):
 *   npx tsx scripts/startup-radar/enrich-hiring-ncr-locations.ts --dry-run
 *
 *   # Live enrichment run (persists verified locations, max 20 startups):
 *   npx tsx scripts/startup-radar/enrich-hiring-ncr-locations.ts --write --limit 20
 *
 *   # Custom concurrency and batch limit:
 *   npx tsx scripts/startup-radar/enrich-hiring-ncr-locations.ts --write --limit 40 --concurrency 3
 */

import "dotenv/config";
import {
  enrichHiringDelhiNcrLocations,
  formatHiringAuditReport,
} from "../../src/lib/startup-radar/hiring-locations";

const args = process.argv.slice(2);

function hasFlag(name: string): boolean {
  return args.includes(name);
}

function argValue(name: string, fallback?: string): string | undefined {
  const i = args.findIndex((a) => a === name);
  if (i === -1) return fallback;
  return args[i + 1] ?? fallback;
}

const isWrite = hasFlag("--write");
const isDryRun = hasFlag("--dry-run") || !isWrite;
const limit = Math.max(1, parseInt(argValue("--limit", "20") || "20", 10));
const concurrency = Math.min(6, Math.max(1, parseInt(argValue("--concurrency", "2") || "2", 10)));

async function main() {
  console.log("═════════════════════════════════════════════════════════════════════════");
  console.log("  STARTUP RADAR — HIRING DELHI NCR STARTUPS LOCATION ENRICHMENT");
  console.log("═════════════════════════════════════════════════════════════════════════");
  console.log(`  Mode:        ${isDryRun ? "DRY-RUN (audit & analysis only)" : "WRITE (live verification & database updates)"}`);
  console.log(`  Limit:       ${limit} candidate startups`);
  console.log(`  Concurrency: ${concurrency}`);
  console.log("─────────────────────────────────────────────────────────────────────────\n");

  const report = await enrichHiringDelhiNcrLocations({
    limit,
    concurrency,
    dryRun: isDryRun,
    onProgress: (done, total, msg) => {
      console.log(`  [${done}/${total}] ${msg}`);
    },
  });

  console.log("\n" + formatHiringAuditReport(report));
}

main()
  .catch((err) => {
    console.error("\n[FATAL ERROR]:", err);
    process.exit(1);
  })
  .finally(async () => {
    try {
      const { prisma } = await import("../../src/lib/prisma");
      await prisma.$disconnect();
    } catch {}
  });
