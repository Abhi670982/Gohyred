#!/usr/bin/env tsx
/**
 * Startup Radar — Location Enrichment Backfill
 *
 * Bounded, resumable, failure-isolated enrichment of Startup Radar companies
 * with VERIFIED physical locations from their official websites.
 *
 * ── FLAG SEMANTICS (important — read before running) ─────────────────────
 *
 *   --limit N      REQUIRED for --write. Hard cap on total companies this
 *                  invocation will process. The run stops after exactly N
 *                  companies regardless of queue depth. This is the primary
 *                  safety control. 0 means "drain everything" and is ONLY
 *                  allowed when --unlimited is also passed (deliberate opt-in).
 *
 *   --batch N      DB-claim chunk size per iteration (default 20, max 200).
 *                  Controls how many rows are atomically claimed from the queue
 *                  in a single DB round-trip, NOT how many total companies
 *                  are processed. --limit is the total cap; --batch is the
 *                  internal page size. Example: --limit 40 --batch 20 claims
 *                  20 rows twice, processes 40 companies total.
 *
 *   --concurrency N  In-process concurrent enrichments (default 2, max 8).
 *
 *   --unlimited    Explicitly opt in to draining the full queue (--limit 0).
 *                  Cannot be used without --write.
 *
 *   --dry-run      Read-only analysis: discovers official sites and addresses
 *                  without geocoding or DB writes. --limit defaults to 10.
 *
 * ── SAFETY PROPERTIES ────────────────────────────────────────────────────
 *
 *   • Resumable: every company is tracked in StartupLocationEnrichment.
 *     Stopping mid-run is safe — the next run picks up from where it left off.
 *     SUCCEEDED companies are never reprocessed.
 *
 *   • No accidental full drain: --write requires --limit or --unlimited.
 *     Running --write without either flag aborts with a clear error.
 *
 *   • No double-claim: the distributed Redis drain lock ensures only ONE
 *     drainer process runs at a time.
 *
 *   • DB disconnect safety: Prisma P1001 / P2024 errors abort the run
 *     cleanly with a non-zero exit code and release the drain lock.
 *
 *   • No fake coordinates: rows without a verified street-level NCR address
 *     stay NULL — no centroids, no jitter, no guesses.
 *
 * ── USAGE ─────────────────────────────────────────────────────────────────
 *
 *   # Analysis only — no DB writes, no geocoding.
 *   npx tsx scripts/backfill-startup-locations.ts --dry-run [--limit 10]
 *
 *   # Process exactly 20 companies (safe, recommended for first runs).
 *   npx tsx scripts/backfill-startup-locations.ts --write --limit 20
 *
 *   # Process exactly 40 companies, 2 at a time.
 *   npx tsx scripts/backfill-startup-locations.ts --write --limit 40 --batch 20 --concurrency 2
 *
 *   # Full queue drain (ONLY when explicitly intended).
 *   npx tsx scripts/backfill-startup-locations.ts --write --unlimited
 */

import "dotenv/config";

// ── Arg parsing ───────────────────────────────────────────────────────────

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
const isUnlimited = hasFlag("--unlimited");

// --batch: internal DB-claim chunk size. Never controls total companies.
const batchSize = Math.min(200, Math.max(1, parseInt(argValue("--batch", "20") || "20", 10)));
// --concurrency: in-process parallelism.
const concurrency = Math.min(8, Math.max(1, parseInt(argValue("--concurrency", "2") || "2", 10)));

// --limit: TOTAL companies this run may process. Required for --write unless
// --unlimited is passed. For --dry-run defaults to 10.
let maxCompanies: number;
if (isDryRun) {
  maxCompanies = Math.max(1, parseInt(argValue("--limit", "10") || "10", 10));
} else if (isUnlimited) {
  maxCompanies = 0; // 0 = drain everything — explicit opt-in
} else {
  const limitRaw = argValue("--limit");
  if (!limitRaw) {
    console.error(
      "\n  ✗  --write requires --limit N (e.g. --limit 20) or --unlimited.\n" +
      "     This prevents accidentally draining the full 400+ company queue.\n" +
      "     Run --dry-run first to inspect what would be processed.\n"
    );
    process.exitCode = 1;
    process.exit(1);
  }
  maxCompanies = Math.max(1, parseInt(limitRaw, 10));
}

// ── Prisma disconnect error detection ────────────────────────────────────

function isPrismaConnectionError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as any).code as string | undefined;
  const message = (err as any).message as string | undefined;
  return (
    code === "P1001" || // Can't reach database server
    code === "P1002" || // DB server timed out
    code === "P2024" || // Timed out fetching a connection from the pool
    (typeof message === "string" && /connect ECONNREFUSED|ENOTFOUND|Connection terminated unexpectedly/i.test(message))
  );
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log("═══════════════════════════════════════════════════════════════");
  console.log("  STARTUP RADAR — COMPANY LOCATION ENRICHMENT BACKFILL");
  console.log("═══════════════════════════════════════════════════════════════");
  console.log(`  Mode           : ${isWrite ? "WRITE (persists verified locations)" : "DRY-RUN (analysis only, no DB writes)"}`);
  console.log(`  --batch        : ${batchSize}  (DB-claim chunk size — NOT the total cap)`);
  console.log(`  --concurrency  : ${concurrency}`);
  console.log(`  --limit        : ${maxCompanies === 0 ? "unlimited (--unlimited passed)" : maxCompanies} companies this run`);
  console.log("───────────────────────────────────────────────────────────────");

  if (isDryRun) {
    console.log("\n  Running READ-ONLY analysis (official-site discovery only).");
    console.log("  No coordinates are geocoded and no DB rows are touched.\n");

    let dryRunAnalysis: ((limit: number) => Promise<any[]>) | undefined;
    try {
      ({ dryRunAnalysis } = await import("../src/lib/startup-radar/location-enrichment"));
    } catch (err) {
      if (isPrismaConnectionError(err)) {
        console.error("\n  ✗ Database connection failed. Check DATABASE_URL and DB availability.");
        process.exitCode = 1;
        return;
      }
      throw err;
    }

    const rows = await dryRunAnalysis!(maxCompanies);

    let withSite = 0, withStreet = 0, withNcr = 0;
    for (const r of rows) {
      if (r.website) withSite++;
      if (r.officesFound > 0) withStreet++;
      if (r.ncrCityOffices > 0) withNcr++;
      console.log(`  • ${r.name}`);
      console.log(`      site: ${r.website || "NOT FOUND"} | addresses: ${r.officesFound} | street+NCR: ${r.ncrCityOffices}`);
      console.log(`      ${r.note}`);
    }
    console.log("───────────────────────────────────────────────────────────────");
    console.log(`  Analyzed: ${rows.length} · official site: ${withSite} · street addresses: ${withStreet} · street+NCR: ${withNcr}`);
    console.log("\n  To persist verified locations, re-run with --write --limit N.");
    return;
  }

  // ── Write mode ────────────────────────────────────────────────────────

  let drainLocationEnrichment: ((opts: any) => Promise<any>) | undefined;
  let prisma: any;

  try {
    ({ drainLocationEnrichment } = await import("../src/lib/startup-radar/location-enrichment"));
    ({ prisma } = await import("../src/lib/prisma"));
  } catch (err) {
    if (isPrismaConnectionError(err)) {
      console.error("\n  ✗ Database connection failed during import. Check DATABASE_URL.");
      process.exitCode = 1;
      return;
    }
    throw err;
  }

  console.log("\n  Draining the location-enrichment queue (bounded)...");
  if (maxCompanies > 0) {
    console.log(`  This run will stop after ${maxCompanies} companies (resume with the same command).\n`);
  } else {
    console.log("  UNLIMITED mode — draining until the queue is empty.\n");
  }

  let stats: any;
  try {
    stats = await drainLocationEnrichment!({
      batchSize,
      concurrency,
      maxCompanies,
      onProgress: (_done: number, total: number, msg: string) => {
        console.log(`  [${total} claimed] ${msg}`);
      },
    });
  } catch (err) {
    if (isPrismaConnectionError(err)) {
      console.error(
        "\n  ✗ Lost database connection during enrichment run.\n" +
        "     The drain lock has been released. Already-processed companies\n" +
        "     retain their enrichment state. Re-run to resume from where it stopped.\n"
      );
      process.exitCode = 1;
      return;
    }
    throw err;
  }

  // Remaining work for the next run — never a full-table scan, always indexed.
  let pending = 0, failedCooling = 0, neverQueued = 0;
  try {
    [pending, failedCooling, neverQueued] = await Promise.all([
      prisma.startupLocationEnrichment.count({ where: { status: { in: ["PENDING", "RUNNING"] } } }),
      prisma.startupLocationEnrichment.count({ where: { status: "FAILED" } }),
      prisma.startup.count({ where: { locationEnrichment: { is: null } } }),
    ]);
  } catch {
    // Non-fatal: can't get remaining counts, but the run itself completed.
    console.warn("  ⚠ Could not fetch remaining queue counts (non-fatal).");
  }

  console.log("\n═══════════════════════════════════════════════════════════════");
  console.log("  ENRICHMENT RUN — REPORT");
  console.log("═══════════════════════════════════════════════════════════════");
  console.log(`  Duration:              ${((stats.durationMs ?? 0) / 1000).toFixed(1)}s`);
  console.log(`  Companies claimed:     ${stats.claimed ?? 0}`);
  console.log(`  Succeeded:             ${stats.succeeded ?? 0}`);
  console.log(`  Failed (cooldown):     ${stats.failed ?? 0}`);
  console.log(`  Verified locations:    ${stats.locationsFound ?? 0}`);
  console.log(`  Radar-eligible:        ${stats.radarEligibleLocations ?? 0}`);
  console.log(`  Cache invalidated:     ${stats.cacheInvalidated ? "YES (once)" : "no (no marker changes)"}`);
  if (stats.skippedReason) {
    console.log(`  Skipped reason:        ${stats.skippedReason}`);
  }
  if ((stats.errors?.length ?? 0) > 0) {
    console.log(`  Errors:                ${stats.errors.length}`);
    for (const e of stats.errors.slice(0, 10)) console.log(`    ✗ ${e}`);
  }
  console.log("───────────────────────────────────────────────────────────────");
  console.log("  Remaining (resumable — re-run the same command):");
  console.log(`    PENDING/RUNNING rows: ${pending}`);
  console.log(`    FAILED (cooldown):    ${failedCooling}`);
  console.log(`    Never queued:         ${neverQueued}`);
  console.log("───────────────────────────────────────────────────────────────");
  const remaining = pending + failedCooling + neverQueued;
  if (remaining > 0 && maxCompanies > 0) {
    console.log(`  To continue: npx tsx scripts/backfill-startup-locations.ts --write --limit ${maxCompanies}`);
  }
  console.log("═══════════════════════════════════════════════════════════════");
}

// ── Shutdown ──────────────────────────────────────────────────────────────

async function shutdown(): Promise<void> {
  try {
    const { prisma } = await import("../src/lib/prisma");
    await prisma.$disconnect();
  } catch { /* ignore — pool may already be closed */ }
  try {
    const { getRedisClient } = await import("../src/lib/redis");
    const redis = getRedisClient();
    if (redis) redis.disconnect();
  } catch { /* ignore */ }
}

main()
  .catch((err) => {
    console.error("[FATAL]:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdown();
  });
