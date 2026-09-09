#!/usr/bin/env tsx
/**
 * Startup Radar — India Geocoder Fallback Controlled Test (~20 companies)
 *
 * Tests the India-focused geocoding fallback (india-geocoder.ts) against
 * approximately 20 currently unresolved NCR companies. Measures all required
 * metrics before recommending whether the full backlog is safe to run.
 *
 * WHAT THIS SCRIPT DOES
 *   - Selects up to 20 companies with verified Indian street addresses already
 *     stored in StartupLocation (precision=EXACT_ADDRESS|BUILDING_OFFICE,
 *     country=India, verified=true) but NO coordinates (lat/lng = NULL) and
 *     NO existing radar-eligible marker.
 *   - For each address, calls geocodeAddressIndia() DIRECTLY (bypasses
 *     Nominatim — we assume Nominatim already failed, which is why the rows
 *     have null coordinates in the first place).
 *   - Measures: resolved, unresolved, provider calls, cache hits, DB
 *     queries/writes, external requests, CPU concurrency, failures/retries,
 *     false-positive rejections.
 *   - In preview mode (default): NO DB writes, NO cache writes. Pure
 *     measurement only.
 *   - In --write mode: writes verified coordinates to StartupLocation rows
 *     and calls syncRadarFlags() for each company that gained a coordinate.
 *
 * PREREQUISITES
 *   - INDIA_GEOCODER_ENABLED=true in .env (or set in shell)
 *   - REDIS_URL set (optional but enables cache-hit measurement)
 *   - MAPMYINDIA_API_KEY set (optional — Photon is used without it)
 *
 * USAGE
 *   # Preview (no writes, no cache, no DB changes):
 *   npx tsx --env-file=.env scripts/india-geocoder-controlled-test.ts
 *
 *   # Write mode (persists verified coordinates + calls syncRadarFlags):
 *   npx tsx --env-file=.env scripts/india-geocoder-controlled-test.ts --write
 *
 *   # Override company count (default 20, max 50):
 *   npx tsx --env-file=.env scripts/india-geocoder-controlled-test.ts --limit 10
 *
 * IMPORTANT: Run this BEFORE enabling the full backlog drain.
 * Only proceed to the full drain when the controlled test shows:
 *   - false-positive rejection rate < 5 %
 *   - resolved rate > 30 % (otherwise the provider is not helping enough)
 *   - no unexpected DB writes outside the selected companies
 *   - all safety checks green
 */

import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { geocodeAddressIndia, getIndiaGeocoderConfig, getIndiaGeocoderInflight } from "../src/lib/startup-radar/india-geocoder";
import { getCachedGeocode, setCachedGeocode } from "../src/lib/startup-radar/geocode-cache";
import { syncRadarFlags, isWithinDelhiNcr } from "../src/lib/startup-radar/location-registry";
import { isIndiaCountry, isRadarEligiblePrecision } from "../src/lib/startup-radar/address";
import { isStreetLevelGeocodeCategory } from "../src/lib/startup-radar/admin-location-validation";
import { invalidateStartupRadarCache } from "../src/lib/startup-radar/cache";
import { getRedisClient } from "../src/lib/redis";
import type { IndiaGeocoderStats } from "../src/lib/startup-radar/india-geocoder";

// ── CLI args ──────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const isWrite = args.includes("--write");
const limitArg = args.find((a) => a.startsWith("--limit"));
const rawLimit = limitArg ? parseInt(limitArg.split("=")[1] ?? args[args.indexOf(limitArg) + 1] ?? "20", 10) : 20;
const LIMIT = Math.min(50, Math.max(1, isNaN(rawLimit) ? 20 : rawLimit));
/** Bounded concurrency for the test — conservative on purpose. */
const CONCURRENCY = 2;

// ── Bounded mapLimit ──────────────────────────────────────────────────────

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => worker()));
  return results;
}

// ── Per-row result ────────────────────────────────────────────────────────

interface RowResult {
  locationId: string;
  startupId: string;
  companyName: string;
  fullAddress: string;
  precision: string;
  /** null = not attempted (cache hit) */
  cacheHit: boolean;
  resolved: boolean;
  lat: number | null;
  lng: number | null;
  provider: "photon" | "mapmyindia" | null;
  externalCalls: number;
  retries: number;
  rejectedByVerification: boolean;
  /** Rejection reason (verification gate that fired) */
  rejectionReason: string | null;
  /** Whether the result was within Delhi NCR bounds (post-verification check) */
  withinNcr: boolean | null;
  /** Geocode category returned by provider */
  category: string | null;
  /** Error / failure message when resolved=false */
  error: string | null;
  durationMs: number;
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const runStart = Date.now();

  console.log("════════════════════════════════════════════════════════════════");
  console.log("  STARTUP RADAR — INDIA GEOCODER FALLBACK CONTROLLED TEST");
  console.log("════════════════════════════════════════════════════════════════");

  // ── 0. Provider config check ──────────────────────────────────────────
  const cfg = getIndiaGeocoderConfig();
  console.log("\n  ── PROVIDER CONFIGURATION ──");
  console.log(`  INDIA_GEOCODER_ENABLED : ${cfg.enabled ? "YES" : "NO  ← set INDIA_GEOCODER_ENABLED=true to run provider calls"}`);
  console.log(`  Photon base URL        : ${cfg.photonBase}`);
  console.log(`  Photon rate limit      : ${cfg.photonRateLimitMs} ms between calls`);
  console.log(`  MapmyIndia configured  : ${cfg.mapmyindiaConfigured ? "YES (MAPMYINDIA_API_KEY set)" : "NO  (Photon only)"}`);
  console.log(`  Max concurrent calls   : ${cfg.maxConcurrent}`);
  console.log(`  Max retries per call   : ${cfg.maxRetries}`);
  console.log(`  Test concurrency       : ${CONCURRENCY} (hard cap for this script)`);
  console.log(`  Mode                   : ${isWrite ? "WRITE — DB writes + syncRadarFlags on successful resolves" : "PREVIEW — no DB writes, no cache writes"}`);
  console.log(`  Limit                  : ${LIMIT} addresses`);

  if (!cfg.enabled) {
    console.log("\n  ⚠  INDIA_GEOCODER_ENABLED is not true.");
    console.log("     All geocodeAddressIndia() calls will return null.");
    console.log("     Set INDIA_GEOCODER_ENABLED=true to run actual provider calls.");
    console.log("     Preview will still measure cache-check and candidate selection.");
  }

  // ── 1. Candidate selection ────────────────────────────────────────────
  console.log("\n  ── CANDIDATE SELECTION ──");
  console.log("  Criteria: StartupLocation with precision IN (EXACT_ADDRESS, BUILDING_OFFICE),");
  console.log("            verified=true, country=India, lat=null, lng=null,");
  console.log("            no radar-eligible location exists for the startup.");
  console.log("  (These are addresses the pipeline discovered but Nominatim could not resolve.)");

  const dbSelectStart = Date.now();
  const candidates = await prisma.startupLocation.findMany({
    where: {
      latitude: null,
      longitude: null,
      verified: true,
      precision: { in: ["EXACT_ADDRESS", "BUILDING_OFFICE"] },
    },
    orderBy: { firstSeenAt: "asc" },
    take: LIMIT * 3, // fetch more than needed so we can filter below
    select: {
      id: true,
      startupId: true,
      address: true,
      streetAddress: true,
      city: true,
      country: true,
      precision: true,
      geocodeError: true,
      startup: {
        select: {
          name: true,
          locations: {
            where: { isRadarEligible: true },
            select: { id: true },
            take: 1,
          },
        },
      },
    },
  });
  const dbSelectMs = Date.now() - dbSelectStart;

  // Filter to India-scoped addresses and to startups that still have no
  // radar-eligible marker (defense — the query above should already exclude
  // them, but a joining approach in Prisma can be verbose; filter in JS).
  const filtered = candidates.filter((c) => {
    if (!isIndiaCountry(c.country ?? "India")) return false;
    if (c.startup.locations.length > 0) return false; // already has a marker
    const addr = c.address || c.streetAddress || "";
    if (addr.length < 8) return false;
    return true;
  });

  const selected = filtered.slice(0, LIMIT);
  console.log(`\n  DB query: ${dbSelectMs} ms | ${candidates.length} raw rows → ${filtered.length} India/unresolved → ${selected.length} selected`);

  if (selected.length === 0) {
    console.log("\n  No candidates found. All India street-level addresses may already be geocoded,");
    console.log("  or no addresses have been extracted yet. Run the enrichment drain first.");
    return;
  }

  // ── 2. Baseline counts ────────────────────────────────────────────────
  const [totalStartups, totalLocations, radarEligible, totalJobs] = await Promise.all([
    prisma.startup.count(),
    prisma.startupLocation.count(),
    prisma.startupLocation.count({ where: { isRadarEligible: true } }),
    prisma.job.count(),
  ]);
  console.log("\n  ── BASELINE COUNTS ──");
  console.log(`  startups total                : ${totalStartups}`);
  console.log(`  startup_locations total       : ${totalLocations}`);
  console.log(`  startup_locations radar-elig  : ${radarEligible}`);
  console.log(`  jobs total (must not change)  : ${totalJobs}`);
  console.log(`  target rows for this test     : ${selected.length}`);

  // ── 3. Cache pre-check ────────────────────────────────────────────────
  console.log("\n  ── CACHE PRE-CHECK ──");
  let cacheHitsPreCheck = 0;
  for (const row of selected) {
    const addr = row.address || row.streetAddress || "";
    const hit = await getCachedGeocode(addr);
    if (hit) cacheHitsPreCheck++;
  }
  console.log(`  Existing cache hits for the ${selected.length} target addresses: ${cacheHitsPreCheck}`);
  if (cacheHitsPreCheck > 0) {
    console.log("  (These will be returned immediately without a provider call — zero egress.)");
  }

  // ── 4. Show selected companies ────────────────────────────────────────
  console.log("\n  ── SELECTED ADDRESSES ──");
  for (let i = 0; i < selected.length; i++) {
    const row = selected[i];
    const addr = row.address || row.streetAddress || "(no address)";
    console.log(`  [${String(i + 1).padStart(2)}] ${row.startup.name}`);
    console.log(`       ${addr.slice(0, 120)}`);
    console.log(`       precision=${row.precision} | geocodeError=${row.geocodeError?.slice(0, 80) ?? "(none)"}`);
  }

  if (!isWrite && !cfg.enabled) {
    console.log("\n  PREVIEW mode with INDIA_GEOCODER_ENABLED=false:");
    console.log("  Skipping provider calls. Set INDIA_GEOCODER_ENABLED=true and re-run to test geocoding.");
    return;
  }

  // ── 5. Geocode each address ───────────────────────────────────────────
  console.log(`\n  ── GEOCODING (concurrency=${CONCURRENCY}, ${isWrite ? "WRITE" : "preview"} mode) ──`);
  const t0 = Date.now();

  const results = await mapLimit(selected, CONCURRENCY, async (row): Promise<RowResult> => {
    const rowStart = Date.now();
    const addr = row.address || row.streetAddress || "";

    // Check cache first (same as resolveAddressCoordinates does).
    const cached = await getCachedGeocode(addr);
    if (cached && cached.latitude != null && cached.longitude != null) {
      return {
        locationId: row.id,
        startupId: row.startupId,
        companyName: row.startup.name,
        fullAddress: addr,
        precision: row.precision,
        cacheHit: true,
        resolved: true,
        lat: cached.latitude,
        lng: cached.longitude,
        provider: cached.provider ?? "nominatim",
        externalCalls: 0,
        retries: 0,
        rejectedByVerification: false,
        rejectionReason: null,
        withinNcr: isWithinDelhiNcr(cached.latitude, cached.longitude),
        category: cached.category,
        error: null,
        durationMs: Date.now() - rowStart,
      };
    }

    // Call the India geocoder fallback (already has internal verification).
    const stats: Partial<IndiaGeocoderStats> = {};
    let geocodeResult: { latitude: number; longitude: number; displayName: string | null; category: string | null } | null = null;
    let error: string | null = null;

    try {
      geocodeResult = await geocodeAddressIndia(addr, stats);
    } catch (err: any) {
      error = err?.message || String(err);
    }

    const resolved = geocodeResult !== null;
    const withinNcr = resolved ? isWithinDelhiNcr(geocodeResult!.latitude, geocodeResult!.longitude) : null;

    // Additional false-positive check: ensure the geocode category is
    // street-level (not a city/district centroid that slipped through).
    let rejectedByCategoryGate = false;
    if (resolved && geocodeResult!.category) {
      if (!isStreetLevelGeocodeCategory(geocodeResult!.category)) {
        rejectedByCategoryGate = true;
        error = `Rejected: category "${geocodeResult!.category}" is not street-level`;
        geocodeResult = null;
      }
    }

    // In write mode: persist verified coordinates and sync flags.
    if (resolved && geocodeResult && isWrite) {
      try {
        await prisma.startupLocation.update({
          where: { id: row.id },
          data: {
            latitude: geocodeResult.latitude,
            longitude: geocodeResult.longitude,
            geocodeError: null,
            isRadarEligible:
              isRadarEligiblePrecision(row.precision) &&
              isWithinDelhiNcr(geocodeResult.latitude, geocodeResult.longitude),
          },
        });
        // Cache the result so it is not re-fetched on the next drain.
        await setCachedGeocode(addr, {
          latitude: geocodeResult.latitude,
          longitude: geocodeResult.longitude,
          displayName: geocodeResult.displayName,
          category: geocodeResult.category,
          provider: stats.provider === "mapmyindia" ? "mapmyindia" : "photon",
        });
      } catch (writeErr: any) {
        error = `Write error: ${writeErr?.message || writeErr}`;
      }
    }

    return {
      locationId: row.id,
      startupId: row.startupId,
      companyName: row.startup.name,
      fullAddress: addr,
      precision: row.precision,
      cacheHit: false,
      resolved: resolved && !rejectedByCategoryGate,
      lat: geocodeResult?.latitude ?? null,
      lng: geocodeResult?.longitude ?? null,
      provider: stats.provider ?? null,
      externalCalls: stats.externalCallsMade ?? 0,
      retries: stats.retriesUsed ?? 0,
      rejectedByVerification: (stats.rejectedByVerification ?? false) || rejectedByCategoryGate,
      rejectionReason: rejectedByCategoryGate ? `category="${geocodeResult?.category}"` : null,
      withinNcr,
      category: geocodeResult?.category ?? null,
      error,
      durationMs: Date.now() - rowStart,
    };
  });

  const geocodeDurationMs = Date.now() - t0;

  // ── 6. Sync radar flags (write mode only) ─────────────────────────────
  let markerChanges = 0;
  if (isWrite) {
    const startupIdsWithCoords = Array.from(
      new Set(results.filter((r) => r.resolved && !r.cacheHit).map((r) => r.startupId))
    );
    for (const startupId of startupIdsWithCoords) {
      const flags = await syncRadarFlags(startupId);
      if (flags.eligible > 0) markerChanges++;
    }
    if (markerChanges > 0) {
      await invalidateStartupRadarCache();
    }
  }

  // ── 7. Metrics ─────────────────────────────────────────────────────────
  const totalRows = results.length;
  const cacheHits = results.filter((r) => r.cacheHit).length;
  const resolvedFresh = results.filter((r) => r.resolved && !r.cacheHit).length;
  const resolvedTotal = results.filter((r) => r.resolved).length;
  const unresolved = totalRows - resolvedTotal;
  const providerCalls = results.reduce((s, r) => s + r.externalCalls, 0);
  const retriesTotal = results.reduce((s, r) => s + r.retries, 0);
  const falsePositiveRejections = results.filter((r) => r.rejectedByVerification).length;
  const photonResolved = results.filter((r) => r.resolved && r.provider === "photon").length;
  const mmiResolved = results.filter((r) => r.resolved && r.provider === "mapmyindia").length;
  const outsideNcr = results.filter((r) => r.resolved && r.withinNcr === false).length;
  const avgDurationMs = totalRows > 0 ? Math.round(results.reduce((s, r) => s + r.durationMs, 0) / totalRows) : 0;
  const peakInflight = getIndiaGeocoderInflight();

  console.log("\n  ── PER-ADDRESS RESULTS ──");
  for (const r of results) {
    const status = r.cacheHit
      ? `CACHE HIT  (${r.provider})`
      : r.resolved
      ? `RESOLVED   [${r.provider}] lat=${r.lat?.toFixed(5)} lng=${r.lng?.toFixed(5)} ncr=${r.withinNcr} cat=${r.category}`
      : `UNRESOLVED ${r.error ? `[${r.error.slice(0, 80)}]` : ""}${r.rejectedByVerification ? " [rejected by verification]" : ""}`;
    console.log(`  ${r.resolved || r.cacheHit ? "✓" : "✗"} ${r.companyName}`);
    console.log(`      ${status}`);
    console.log(`      address: ${r.fullAddress.slice(0, 100)} | precision=${r.precision} | ${r.durationMs} ms | calls=${r.externalCalls} retries=${r.retries}`);
  }

  // Post-run DB counts (write mode).
  let afterRadarEligible = radarEligible;
  let afterJobs = totalJobs;
  if (isWrite) {
    [afterRadarEligible, afterJobs] = await Promise.all([
      prisma.startupLocation.count({ where: { isRadarEligible: true } }),
      prisma.job.count(),
    ]);
  }

  console.log("\n  ── METRICS SUMMARY ──");
  console.log(`  Companies tested           : ${totalRows}`);
  console.log(`  ──────────────────────────────────────────────`);
  console.log(`  Resolved (total)           : ${resolvedTotal}  (${Math.round(resolvedTotal / totalRows * 100)} %)`);
  console.log(`    ↳ from cache             : ${cacheHits}`);
  console.log(`    ↳ fresh (provider call)  : ${resolvedFresh}`);
  console.log(`    ↳ via Photon             : ${photonResolved}`);
  console.log(`    ↳ via MapmyIndia         : ${mmiResolved}`);
  console.log(`  Unresolved                 : ${unresolved}  (${Math.round(unresolved / totalRows * 100)} %)`);
  console.log(`  ──────────────────────────────────────────────`);
  console.log(`  Provider calls (external)  : ${providerCalls}`);
  console.log(`  Cache hits (zero-egress)   : ${cacheHits}`);
  console.log(`  Retries used               : ${retriesTotal}`);
  console.log(`  False-positive rejections  : ${falsePositiveRejections}  (${totalRows > 0 ? Math.round(falsePositiveRejections / totalRows * 100) : 0} %)`);
  console.log(`    (results that passed provider but failed verification gates)`);
  console.log(`  Results outside NCR bounds : ${outsideNcr}  (these would have been rejected anyway)`);
  console.log(`  ──────────────────────────────────────────────`);
  console.log(`  DB queries (selection)     : 1 findMany + pre-check cache reads + ${isWrite ? "writes per resolved row + syncRadarFlags calls" : "0 writes (preview)"}`);
  console.log(`  DB writes (this run)       : ${isWrite ? `${resolvedFresh} location updates + ${markerChanges} syncRadarFlags` : "0 (preview mode)"}`);
  console.log(`  Radar cache invalidated    : ${isWrite && markerChanges > 0 ? "YES (once)" : "NO"}`);
  console.log(`  Marker changes             : ${isWrite ? markerChanges : "N/A (preview)"}`);
  console.log(`  ──────────────────────────────────────────────`);
  console.log(`  Geocode duration           : ${geocodeDurationMs} ms (${CONCURRENCY} concurrent)`);
  console.log(`  Avg per address            : ${avgDurationMs} ms`);
  console.log(`  Peak concurrency inflight  : ${peakInflight} (max allowed: ${cfg.maxConcurrent})`);
  console.log(`  Total test duration        : ${Date.now() - runStart} ms`);

  // ── 8. Safety checks ─────────────────────────────────────────────────
  console.log("\n  ── SAFETY CHECKS ──");
  const jobsUnchanged = afterJobs === totalJobs;
  console.log(`  jobs table unchanged       : ${jobsUnchanged ? "YES ✓" : `NO ✗ — was ${totalJobs}, now ${afterJobs}`}`);
  if (isWrite) {
    const radarGain = afterRadarEligible - radarEligible;
    console.log(`  radar-eligible gain        : +${radarGain} locations`);
    // Verify only the selected locations were touched.
    const recentWrites = await prisma.startupLocation.findMany({
      where: {
        updatedAt: { gte: new Date(runStart) },
        id: { notIn: selected.map((r) => r.id) },
      },
      select: { id: true, startupId: true },
    });
    const unexpectedWrites = recentWrites.length;
    console.log(`  unexpected DB writes       : ${unexpectedWrites === 0 ? "0 ✓" : `${unexpectedWrites} ✗ — outside selected set`}`);
  }
  const falsePositivePct = totalRows > 0 ? (falsePositiveRejections / totalRows) * 100 : 0;
  const resolvedPct = totalRows > 0 ? (resolvedFresh / totalRows) * 100 : 0;
  console.log(`  false-positive rate        : ${falsePositivePct.toFixed(1)} % ${falsePositivePct < 5 ? "✓ (<5%)" : "⚠ (≥5% — review rejected results)"}`);
  console.log(`  fresh resolve rate         : ${resolvedPct.toFixed(1)} % ${resolvedPct >= 30 ? "✓ (≥30%)" : cfg.enabled ? "⚠ (<30% — provider may not be helping enough)" : "(n/a — provider disabled)"}`);

  // ── 9. Backlog readiness verdict ──────────────────────────────────────
  console.log("\n  ── BACKLOG READINESS VERDICT ──");
  const safe =
    jobsUnchanged &&
    falsePositivePct < 5 &&
    (resolvedPct >= 30 || !cfg.enabled);
  if (!cfg.enabled) {
    console.log("  ⚠  INDIA_GEOCODER_ENABLED=false — enable it and re-run to get a real verdict.");
  } else if (safe) {
    console.log("  ✓  SAFE to run the full enrichment backlog.");
    console.log("     Command: npx tsx --env-file=.env scripts/backfill-startup-locations.ts --write");
  } else {
    console.log("  ✗  NOT SAFE — review the checks above before running the full backlog.");
    if (!jobsUnchanged) console.log("     • jobs table changed unexpectedly");
    if (falsePositivePct >= 5) console.log("     • false-positive rejection rate too high");
    if (resolvedPct < 30) console.log("     • fresh resolve rate too low");
  }

  console.log("════════════════════════════════════════════════════════════════");
}

// ── Shutdown ──────────────────────────────────────────────────────────────

async function shutdown(): Promise<void> {
  try { await prisma.$disconnect(); } catch { /* ignore */ }
  try { const r = getRedisClient(); if (r) r.disconnect(); } catch { /* ignore */ }
}

main()
  .catch((err) => {
    console.error("[FATAL]:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdown();
  });
