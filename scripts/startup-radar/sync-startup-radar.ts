#!/usr/bin/env tsx
/**
 * Startup Radar Independent Synchronization Runner
 *
 * Standalone CLI script to trigger the dedicated Startup Radar synchronization.
 * Completely separate from job crawlers.
 *
 * Usage:
 *   npx tsx scripts/startup-radar/sync-startup-radar.ts
 *   npx tsx scripts/startup-radar/sync-startup-radar.ts --skip-discovery
 *   npx tsx scripts/startup-radar/sync-startup-radar.ts --skip-recount
 *   npx tsx scripts/startup-radar/sync-startup-radar.ts --trigger=ADMIN_MANUAL
 */

import { prisma } from "@/lib/prisma";
import { runStartupRadarSync } from "@/lib/startup-radar/sync-service";

const args = process.argv.slice(2);

function getArg(name: string, fallback: string): string {
  const idx = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (idx === -1) return fallback;
  const raw = args[idx];
  if (raw.includes("=")) return raw.split("=")[1];
  return args[idx + 1] || fallback;
}

async function main() {
  console.log("============================================================");
  console.log("=== STARTUP RADAR INDEPENDENT SYNCHRONIZATION ===");
  console.log("============================================================");

  const skipDiscovery = args.includes("--skip-discovery");
  const skipRecount = args.includes("--skip-recount");
  const trigger = getArg("trigger", "CLI_MANUAL");
  const companiesArg = getArg("companies", "");
  const targetCompanies = companiesArg
    ? companiesArg.split(",").map((c) => c.trim()).filter(Boolean)
    : undefined;

  try {
    await prisma.$connect();
  } catch (err: any) {
    console.error("[Startup Radar Sync] Database connection failed:", err.message);
    process.exit(1);
  }

  try {
    const result = await runStartupRadarSync({
      skipDiscovery,
      skipRecount,
      targetCompanies,
      triggeredBy: trigger,
    });

    console.log("============================================================");
    console.log(`=== SYNC RESULT: ${result.success ? "SUCCESS" : "FAILED/SKIPPED"} ===`);
    console.log("============================================================");
    console.log(`  Duration       : ${(result.durationMs / 1000).toFixed(1)}s`);
    console.log(`  Startups Created: ${result.startupsCreated}`);
    console.log(`  Startups Skipped: ${result.startupsSkipped}`);
    console.log(`  Enrichment Queued: ${result.enrichmentQueued}`);
    console.log(`  Counts Refreshed: ${result.activeJobCountsUpdated}`);
    console.log(`  Errors         : ${result.errors}`);
    if (result.reason) {
      console.log(`  Reason         : ${result.reason}`);
    }
    console.log("============================================================");

    if (!result.success && result.reason !== "ALREADY_IN_PROGRESS") {
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(async (err) => {
  console.error("[Startup Radar Sync Fatal Error]:", err);
  await prisma.$disconnect();
  process.exit(1);
});

