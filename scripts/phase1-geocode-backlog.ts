#!/usr/bin/env tsx
/**
 * Phase 1 — Process the geocode backlog (verified NCR street-level addresses)
 *
 * Reuses the EXISTING geocode-backlog path only:
 *   - processGeocodeBacklog (location-registry.ts)
 *   - resolveAddressCoordinates → geocode-cache.ts → geocoder.ts (Nominatim,
 *     rate-limited 1 req/s, address-normalized Redis cache)
 *   - syncRadarFlags / isWithinDelhiNcr / isIndiaCountry (registry + address.ts)
 *
 * NO website discovery. NO SerpAPI. NO crawling. NO city geocoding.
 * Only verified street-level registry rows (precision EXACT_ADDRESS /
 * BUILDING_OFFICE, verified=true, no coordinates yet) are retried.
 *
 * Safety:
 *   - bounded: limit rows max per run (default 40, hard max 200)
 *   - jobs table is never touched
 *   - rows that fail geocoding stay retryable (geocodeError recorded, no coords)
 *   - Radar cache invalidated ONCE after the run, only if ≥1 location gained
 *     coordinates (mirrors the /api/map/geocode endpoint behavior)
 *   - refuses to run while the enrichment drain lock is held
 *
 * Usage:
 *   npx tsx scripts/phase1-geocode-backlog.ts --dry-run   # list backlog only
 *   npx tsx scripts/phase1-geocode-backlog.ts             # process up to 40
 *   npx tsx scripts/phase1-geocode-backlog.ts --limit 8   # process 8
 */

import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { processGeocodeBacklog } from "../src/lib/startup-radar/location-registry";
import { invalidateStartupRadarCache } from "../src/lib/startup-radar/cache";
import { getRedisClient } from "../src/lib/redis";

const DRAIN_LOCK_KEY = "startup_radar:enrichment_drain_lock:v1";
const RADAR_CACHE_KEY = "startup_radar:public_dataset:v3";

const args = process.argv.slice(2);
const isDryRun = args.includes("--dry-run");

function argValue(name: string): string | undefined {
  const i = args.findIndex((a) => a.startsWith(name));
  if (i === -1) return undefined;
  return args[i].includes("=") ? args[i].split("=")[1] : args[i + 1];
}
const limit = Math.min(200, Math.max(1, parseInt(argValue("--limit") || "40", 10)));

// ── Baseline counts ────────────────────────────────────────────────────────

async function recordBaseline(tag: string) {
  const [startups, jobs, locations, enrichment, withCoords, radarEligible] = await Promise.all([
    prisma.startup.count(),
    prisma.job.count(),
    prisma.startupLocation.count(),
    prisma.startupLocationEnrichment.count(),
    prisma.startupLocation.count({ where: { latitude: { not: null }, longitude: { not: null } } }),
    prisma.startupLocation.count({ where: { isRadarEligible: true, latitude: { not: null }, longitude: { not: null } } }),
  ]);
  const eligibleGroups = await prisma.startupLocation.groupBy({
    by: ["startupId"],
    where: { isRadarEligible: true, latitude: { not: null }, longitude: { not: null } },
    _count: true,
  });
  return { tag, startups, jobs, locations, enrichment, withCoords, radarEligible, radarEligibleStartups: eligibleGroups.length };
}

function printCounts(b: ReturnType<typeof recordBaseline> extends Promise<infer T> ? T : never) {
  console.log(`  ${b.tag}`);
  console.log(`    startups:                        ${b.startups}`);
  console.log(`    jobs (must NEVER change):        ${b.jobs}`);
  console.log(`    startup_locations:               ${b.locations}`);
  console.log(`    startup_location_enrichment:     ${b.enrichment}`);
  console.log(`    locations with coordinates:      ${b.withCoords}`);
  console.log(`    radar-eligible locations:        ${b.radarEligible}`);
  console.log(`    startups with radar marker:      ${b.radarEligibleStartups}`);
}

interface BacklogRow {
  id: string;
  startupId: string;
  address: string | null;
  city: string | null;
  country: string | null;
  precision: string;
  source: string;
  geocodeError: string | null;
}

async function fetchBacklog(): Promise<BacklogRow[]> {
  return prisma.startupLocation.findMany({
    where: {
      latitude: null,
      longitude: null,
      verified: true,
      precision: { in: ["EXACT_ADDRESS", "BUILDING_OFFICE"] },
    },
    orderBy: { updatedAt: "asc" },
    select: {
      id: true,
      startupId: true,
      address: true,
      city: true,
      country: true,
      precision: true,
      source: true,
      geocodeError: true,
    },
  });
}

// ── NCR classification of the backlog (report only — the registry decides) ──

const NCR_HINTS = ["delhi", "gurugram", "gurgaon", "noida", "ghaziabad", "faridabad"];
function looksNcr(row: BacklogRow): boolean {
  const text = `${row.address || ""} ${row.city || ""}`.toLowerCase();
  return NCR_HINTS.some((h) => text.includes(h));
}

// ── Collision audit (display/report only — never moves coordinates) ───────

async function collisionAudit(): Promise<void> {
  const rows = await prisma.startupLocation.findMany({
    where: { latitude: { not: null }, longitude: { not: null }, isRadarEligible: true },
    select: { latitude: true, longitude: true, startupId: true, address: true, city: true },
  });
  const groups = new Map<string, { lat: number; lng: number; startups: Set<string>; addresses: string[] }>();
  for (const r of rows) {
    // Round to ~11 m grid for grouping; exact equality is too strict for float storage.
    const key = `${r.latitude!.toFixed(4)},${r.longitude!.toFixed(4)}`;
    const g = groups.get(key) || { lat: r.latitude!, lng: r.longitude!, startups: new Set<string>(), addresses: [] };
    g.startups.add(r.startupId);
    if (r.address) g.addresses.push(r.address);
    groups.set(key, g);
  }
  const collisions = Array.from(groups.values()).filter((g) => g.startups.size > 1);
  console.log(`\n  ── COORDINATE COLLISION AUDIT ──`);
  console.log(`  distinct coordinate groups: ${groups.size} | collisions (>1 company): ${collisions.length}`);
  for (const g of collisions) {
    console.log(`  • (${g.lat.toFixed(5)}, ${g.lng.toFixed(5)}) → ${g.startups.size} companies`);
    for (const a of Array.from(new Set(g.addresses)).slice(0, 3)) console.log(`      ${a}`);
  }
  if (collisions.length === 0) console.log(`  No collisions — every marker sits on its own verified address.`);
}

// ── Cache verification ─────────────────────────────────────────────────────

async function verifyRadarCache(): Promise<void> {
  const redis = getRedisClient();
  if (!redis) {
    console.log(`\n  ── RADAR CACHE ──\n  Redis unavailable (dev no-op mode) — cache verification skipped.`);
    return;
  }
  const raw = await redis.get(RADAR_CACHE_KEY);
  if (!raw) {
    console.log(`\n  ── RADAR CACHE ──\n  Cache key absent — next /api/map/startups request rebuilds from DB (correct).`);
    return;
  }
  const parsed = JSON.parse(raw) as { data: any[]; cachedAt: number };
  const data = Array.isArray(parsed.data) ? parsed.data : [];
  const withCoords = data.filter((s) => s.latitude != null && s.longitude != null);
  console.log(`\n  ── RADAR CACHE (post-invalidation dataset) ──`);
  console.log(`  cached dataset size:        ${data.length}`);
  console.log(`  entries with coordinates:   ${withCoords.length}`);
  console.log(`  cache age:                  ${Math.round((Date.now() - parsed.cachedAt) / 60000)} min`);
  const centroidCoords: Record<string, { lat: number; lng: number }> = {
    "28.6139,77.2090": "Delhi", "28.4595,77.0266": "Gurugram", "28.5355,77.3910": "Noida",
    "28.4089,77.3178": "Faridabad", "28.6692,77.4538": "Ghaziabad", "28.4744,77.5040": "Greater Noida",
  };
  const centroidHits = withCoords.filter((s) => centroidCoords[`${Number(s.latitude).toFixed(4)},${Number(s.longitude).toFixed(4)}`]);
  console.log(`  city-centroid coordinates:  ${centroidHits.length === 0 ? "NONE (correct)" : `${centroidHits.length} FOUND — REGRESSION`}`);
  for (const s of withCoords.slice(0, 10)) {
    console.log(`  • ${s.name} → (${Number(s.latitude).toFixed(5)}, ${Number(s.longitude).toFixed(5)}) city=${s.city || "-"}`);
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log("═══════════════════════════════════════════════════════════════");
  console.log("  PHASE 1 — GEOCODE BACKLOG (verified NCR street addresses)");
  console.log("═══════════════════════════════════════════════════════════════");
  console.log(`  Mode:   ${isDryRun ? "DRY RUN (list only, no geocoding, no writes)" : "WRITE (existing processGeocodeBacklog path)"}`);
  console.log(`  Limit:  ${limit}`);
  console.log("───────────────────────────────────────────────────────────────");

  const before = await recordBaseline("BEFORE");
  printCounts(before);

  const backlog = await fetchBacklog();
  const ncrRows = backlog.filter(looksNcr);
  const indiaRows = backlog.filter((r) => /^(in|ind|india)$/i.test((r.country || "").trim()));
  console.log(`\n  ── BACKLOG ──`);
  console.log(`  total verified street-level rows without coordinates: ${backlog.length}`);
  console.log(`  India-country rows:                                   ${indiaRows.length}`);
  console.log(`  rows whose text references an NCR city:               ${ncrRows.length}`);
  for (const r of backlog) {
    const tag = looksNcr(r) ? "NCR?" : "    ";
    console.log(`  ${tag} [${r.precision}] (${r.country}) ${r.address}`);
    console.log(`       startup=${r.startupId} source=${r.source} prevError=${r.geocodeError ? r.geocodeError.slice(0, 60) : "none"}`);
  }

  if (isDryRun) {
    console.log(`\n  Dry run complete — nothing was geocoded or written.`);
    return;
  }

  // Refuse to run while an enrichment drain holds the lock (avoid concurrent
  // geocoding load against Nominatim / DB).
  const redis = getRedisClient();
  if (redis) {
    const lock = await redis.get(DRAIN_LOCK_KEY);
    if (lock) {
      console.error(`\n  ✗ Enrichment drain lock is held — aborting to avoid concurrent geocode load.`);
      return;
    }
  }

  console.log(`\n  ── PROCESSING (existing processGeocodeBacklog, ${limit} max) ──`);
  const result = await processGeocodeBacklog(limit);
  console.log(`  geocoded: ${result.geocoded} | failed: ${result.failed} | startups with marker changes: ${result.markersChanged}`);

  // Single cache invalidation for the whole run — only when something geocoded.
  if (result.geocoded > 0) {
    await invalidateStartupRadarCache();
    console.log(`  Radar cache: invalidated ONCE (markers changed)`);
  } else {
    console.log(`  Radar cache: NOT invalidated (zero marker changes — correct)`);
  }

  const after = await recordBaseline("AFTER");
  printCounts(after);

  console.log(`\n  ── DELTA ──`);
  console.log(`  jobs unchanged:                  ${before.jobs === after.jobs ? "YES" : "NO — ABORT SIGNAL"}`);
  console.log(`  locations total:                 ${before.locations} → ${after.locations} (delta ${after.locations - before.locations})`);
  console.log(`  enrichment rows:                 ${before.enrichment} → ${after.enrichment} (delta ${after.enrichment - before.enrichment})`);
  console.log(`  locations with coordinates:      ${before.withCoords} → ${after.withCoords} (+${after.withCoords - before.withCoords})`);
  console.log(`  radar-eligible locations:        ${before.radarEligible} → ${after.radarEligible} (+${after.radarEligible - before.radarEligible})`);
  console.log(`  startups with radar marker:      ${before.radarEligibleStartups} → ${after.radarEligibleStartups} (+${after.radarEligibleStartups - before.radarEligibleStartups})`);

  // Show exactly which rows changed.
  const processedIds = new Set(backlog.slice(0, limit).map((r) => r.id));
  const changed = await prisma.startupLocation.findMany({
    where: { id: { in: Array.from(processedIds) } },
    select: {
      id: true, startupId: true, address: true, city: true, country: true,
      latitude: true, longitude: true, isRadarEligible: true, geocodeError: true, isPrimary: true,
      startup: { select: { name: true, dataSource: true } },
    },
  });
  console.log(`\n  ── PER-ROW RESULT ──`);
  for (const r of changed) {
    const status = r.latitude != null ? (r.isRadarEligible ? "GEOCODED+ELIGIBLE" : "geocoded (outside NCR)") : "FAILED (retryable)";
    console.log(`  • [${status}] ${r.startup.name}`);
    console.log(`      ${r.address}`);
    console.log(`      lat=${r.latitude ?? "NULL"} lng=${r.longitude ?? "NULL"} eligible=${r.isRadarEligible} primary=${r.isPrimary}${r.geocodeError ? ` err=${r.geocodeError.slice(0, 70)}` : ""}`);
  }

  // Duplicate-address check across the whole registry.
  const dupCheck = await prisma.startupLocation.groupBy({
    by: ["address"],
    where: { address: { not: null } },
    _count: { startupId: true },
    having: { address: { _count: { gt: 1 } } },
  });
  console.log(`\n  ── DUPLICATE ADDRESS CHECK ──`);
  console.log(`  addresses shared by >1 location row: ${dupCheck.length}`);
  for (const d of dupCheck) {
    console.log(`  • (${d._count.startupId} rows) ${d.address}`);
  }

  await collisionAudit();
  await verifyRadarCache();

  console.log(`\n═══════════════════════════════════════════════════════════════`);
  console.log(`  PHASE 1 RESULT: ${result.geocoded} geocoded, ${result.failed} failed (retryable), ${result.markersChanged} startups with marker changes`);
  console.log(`═══════════════════════════════════════════════════════════════`);
}

main()
  .catch((err) => {
    console.error("[FATAL]:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    try { await prisma.$disconnect(); } catch { /* ignore */ }
    try {
      const redis = getRedisClient();
      if (redis) redis.disconnect();
    } catch { /* ignore */ }
  });
