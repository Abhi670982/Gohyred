#!/usr/bin/env tsx
/**
 * Startup Radar — 5-Company NCR Targeted Geocoder Test
 *
 * Tests the FIXED India geocoder fallback (india-geocoder.ts) against the
 * 5 specific NCR addresses that failed in the 20-company write test.
 *
 * WHAT THIS DOES
 *   Directly calls geocodeAddressIndia() for each of the 5 known addresses
 *   (bypassing Nominatim, which already failed for these rows), applies all
 *   verification gates, and measures every required metric.
 *
 * PREREQUISITES
 *   INDIA_GEOCODER_ENABLED=true in .env
 *
 * USAGE
 *   # Preview (no DB writes, no cache writes):
 *   npx tsx --env-file=.env scripts/ncr-5company-test.ts
 *
 *   # Write (persist coordinates + syncRadarFlags):
 *   npx tsx --env-file=.env scripts/ncr-5company-test.ts --write
 */

import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import {
  geocodeAddressIndia,
  getIndiaGeocoderConfig,
  buildQueryVariants,
  isLikelyNonNcrCity,
  type IndiaGeocoderStats,
} from "../src/lib/startup-radar/india-geocoder";
import { getCachedGeocode, setCachedGeocode } from "../src/lib/startup-radar/geocode-cache";
import { syncRadarFlags, isWithinDelhiNcr } from "../src/lib/startup-radar/location-registry";
import { isRadarEligiblePrecision, extractAddressDiscriminators } from "../src/lib/startup-radar/address";
import { isStreetLevelGeocodeCategory } from "../src/lib/startup-radar/admin-location-validation";
import { invalidateStartupRadarCache } from "../src/lib/startup-radar/cache";
import { getRedisClient } from "../src/lib/redis";

// ── CLI args ──────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const isWrite = args.includes("--write");

// ── Target companies ──────────────────────────────────────────────────────

// These are the 5 genuine NCR companies from the 20-company test backlog.
// We look them up by partial company name match to find their StartupLocation rows.
const TARGET_COMPANIES = [
  "Policybazaar",
  "Insurity",
  "BOLD",
  "Times Internet",
  "Wood Mackenzie",
];

// ── Bounded concurrency (2 — conservative for the test) ──────────────────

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

// ── Per-row result type ────────────────────────────────────────────────────

interface RowResult {
  locationId: string;
  startupId: string;
  companyName: string;
  storedCity: string | null;
  fullAddress: string;
  precision: string;
  preFilteredNonNcr: boolean;
  cacheHit: boolean;
  resolved: boolean;
  lat: number | null;
  lng: number | null;
  provider: "photon" | "mapmyindia" | null;
  externalCalls: number;
  transientRetries: number;
  rejectedByVerification: boolean;
  categoryRejected: boolean;
  withinNcr: boolean | null;
  category: string | null;
  variantsTriedCount: number;
  queriesTriedLabels: string[];
  error: string | null;
  durationMs: number;
  dbWritten: boolean;
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const runStart = Date.now();

  console.log("════════════════════════════════════════════════════════════════");
  console.log("  STARTUP RADAR — 5-COMPANY NCR TARGETED GEOCODER TEST");
  console.log("════════════════════════════════════════════════════════════════");

  // ── Config check ──────────────────────────────────────────────────────
  const cfg = getIndiaGeocoderConfig();
  console.log("\n  ── PROVIDER CONFIGURATION ──");
  console.log(`  INDIA_GEOCODER_ENABLED : ${cfg.enabled ? "YES ✓" : "NO  ← set INDIA_GEOCODER_ENABLED=true"}`);
  console.log(`  Photon base URL        : ${cfg.photonBase}`);
  console.log(`  Photon rate limit      : ${cfg.photonRateLimitMs} ms`);
  console.log(`  MapmyIndia configured  : ${cfg.mapmyindiaConfigured ? "YES" : "NO (Photon only)"}`);
  console.log(`  Max concurrent         : ${cfg.maxConcurrent}`);
  console.log(`  Mode                   : ${isWrite ? "WRITE — DB writes enabled" : "PREVIEW — no DB writes"}`);

  if (!cfg.enabled) {
    console.error("\n  ✗ INDIA_GEOCODER_ENABLED is not true. Set it and re-run.");
    process.exitCode = 1;
    return;
  }

  // ── Baseline ──────────────────────────────────────────────────────────
  const [totalJobs, totalStartups, radarEligibleBefore] = await Promise.all([
    prisma.job.count(),
    prisma.startup.count(),
    prisma.startupLocation.count({ where: { isRadarEligible: true } }),
  ]);
  console.log(`\n  ── BASELINE ──`);
  console.log(`  jobs (must not change)        : ${totalJobs}`);
  console.log(`  startups (must not change)    : ${totalStartups}`);
  console.log(`  radar-eligible locations      : ${radarEligibleBefore}`);

  // ── Candidate lookup ─────────────────────────────────────────────────
  console.log("\n  ── LOOKING UP TARGET LOCATIONS ──");

  // Find StartupLocation rows for the target companies:
  // - precision EXACT_ADDRESS or BUILDING_OFFICE
  // - verified=true, latitude=null (not yet geocoded)
  // - startup name matches one of our targets
  const allCandidates = await prisma.startupLocation.findMany({
    where: {
      latitude: null,
      longitude: null,
      verified: true,
      precision: { in: ["EXACT_ADDRESS", "BUILDING_OFFICE"] },
      startup: {
        name: { in: TARGET_COMPANIES },
      },
    },
    select: {
      id: true,
      startupId: true,
      address: true,
      streetAddress: true,
      city: true,
      country: true,
      precision: true,
      geocodeError: true,
      startup: { select: { name: true } },
    },
    orderBy: { firstSeenAt: "asc" },
  });

  // Group by company name — take the most relevant NCR address per company.
  const byCompany = new Map<string, typeof allCandidates[0]>();
  for (const row of allCandidates) {
    const name = row.startup.name;
    const existing = byCompany.get(name);
    // Prefer rows that mention an NCR city; among those, prefer EXACT_ADDRESS.
    if (!existing) {
      byCompany.set(name, row);
    } else {
      // Prefer the one that looks more NCR-relevant.
      const addr = (row.address || row.streetAddress || "").toLowerCase();
      const existAddr = (existing.address || existing.streetAddress || "").toLowerCase();
      const addrNcr = /\b(noida|gurugram|gurgaon|delhi|faridabad|ghaziabad)\b/.test(addr);
      const existNcr = /\b(noida|gurugram|gurgaon|delhi|faridabad|ghaziabad)\b/.test(existAddr);
      if (addrNcr && !existNcr) byCompany.set(name, row);
      else if (addrNcr && existNcr && row.precision === "EXACT_ADDRESS" && existing.precision !== "EXACT_ADDRESS") {
        byCompany.set(name, row);
      }
    }
  }

  const targets = Array.from(byCompany.values());

  if (targets.length === 0) {
    console.log("\n  No matching unresolved NCR locations found for the target companies.");
    console.log("  (They may already be geocoded, or their StartupLocation rows don't exist yet.)");
    console.log("  Run the enrichment drain first: npx tsx scripts/backfill-startup-locations.ts --write");
    return;
  }

  console.log(`  Found ${targets.length} target location rows (from ${allCandidates.length} total candidates):`);
  for (const t of targets) {
    const addr = t.address || t.streetAddress || "(no address)";
    const variants = buildQueryVariants(addr);
    const preFiltered = isLikelyNonNcrCity(t.city);
    const disc = extractAddressDiscriminators(addr);
    console.log(`\n  • ${t.startup.name} [${t.precision}]`);
    console.log(`    city="${t.city}" | preFilter=${preFiltered ? "SKIP (non-NCR)" : "pass"}`);
    console.log(`    address: ${addr.slice(0, 120)}`);
    console.log(`    discriminators: pin=${disc.pin} sector=${disc.sectorToken} city=${disc.city}`);
    console.log(`    query variants (${variants.length}):`);
    for (const v of variants) {
      console.log(`      [${v.label}${v.strictType ? " strict" : ""}] "${v.query.slice(0, 100)}"`);
    }
  }

  // ── Cache pre-check ───────────────────────────────────────────────────
  let cacheHitsPre = 0;
  for (const t of targets) {
    const addr = t.address || t.streetAddress || "";
    const cached = await getCachedGeocode(addr);
    if (cached?.latitude != null) cacheHitsPre++;
  }
  console.log(`\n  Cache pre-check: ${cacheHitsPre} of ${targets.length} already cached`);

  // ── Geocode ───────────────────────────────────────────────────────────
  console.log(`\n  ── GEOCODING (concurrency=2, mode=${isWrite ? "WRITE" : "preview"}) ──`);
  const geocodeStart = Date.now();

  const results = await mapLimit(targets, 2, async (row): Promise<RowResult> => {
    const rowStart = Date.now();
    const addr = row.address || row.streetAddress || "";
    const companyName = row.startup.name;

    // Cache check.
    const cached = await getCachedGeocode(addr);
    if (cached?.latitude != null && cached?.longitude != null) {
      return {
        locationId: row.id, startupId: row.startupId, companyName, storedCity: row.city,
        fullAddress: addr, precision: row.precision, preFilteredNonNcr: false, cacheHit: true,
        resolved: true, lat: cached.latitude, lng: cached.longitude,
        provider: cached.provider ?? "nominatim", externalCalls: 0, transientRetries: 0,
        rejectedByVerification: false, categoryRejected: false,
        withinNcr: isWithinDelhiNcr(cached.latitude, cached.longitude),
        category: cached.category, variantsTriedCount: 0, queriesTriedLabels: ["cache"],
        error: null, durationMs: Date.now() - rowStart, dbWritten: false,
      };
    }

    // Pre-filter check.
    if (isLikelyNonNcrCity(row.city)) {
      return {
        locationId: row.id, startupId: row.startupId, companyName, storedCity: row.city,
        fullAddress: addr, precision: row.precision, preFilteredNonNcr: true, cacheHit: false,
        resolved: false, lat: null, lng: null, provider: null, externalCalls: 0, transientRetries: 0,
        rejectedByVerification: false, categoryRejected: false, withinNcr: null, category: null,
        variantsTriedCount: 0, queriesTriedLabels: ["pre-filtered"],
        error: `Pre-filtered: city "${row.city}" is non-NCR`, durationMs: Date.now() - rowStart, dbWritten: false,
      };
    }

    // Call India geocoder.
    const stats: Partial<IndiaGeocoderStats> = {};
    let geocodeResult: { latitude: number; longitude: number; displayName: string | null; category: string | null } | null = null;
    let error: string | null = null;
    const variants = buildQueryVariants(addr);

    try {
      geocodeResult = await geocodeAddressIndia(addr, stats, row.city);
    } catch (err: any) {
      error = err?.message || String(err);
    }

    let categoryRejected = false;
    if (geocodeResult?.category && !isStreetLevelGeocodeCategory(geocodeResult.category)) {
      categoryRejected = true;
      error = `Category "${geocodeResult.category}" is not street-level`;
      geocodeResult = null;
    }

    const resolved = geocodeResult !== null;
    const withinNcr = resolved ? isWithinDelhiNcr(geocodeResult!.latitude, geocodeResult!.longitude) : null;

    let dbWritten = false;
    if (resolved && geocodeResult && isWrite) {
      try {
        const eligible = isRadarEligiblePrecision(row.precision) &&
          isWithinDelhiNcr(geocodeResult!.latitude, geocodeResult!.longitude);
        await prisma.startupLocation.update({
          where: { id: row.id },
          data: {
            latitude: geocodeResult!.latitude,
            longitude: geocodeResult!.longitude,
            geocodeError: null,
            isRadarEligible: eligible,
          },
        });
        await setCachedGeocode(addr, {
          latitude: geocodeResult!.latitude,
          longitude: geocodeResult!.longitude,
          displayName: geocodeResult!.displayName,
          category: geocodeResult!.category,
          provider: stats.provider === "mapmyindia" ? "mapmyindia" : "photon",
        });
        dbWritten = true;
      } catch (writeErr: any) {
        error = `Write error: ${writeErr?.message || writeErr}`;
      }
    }

    return {
      locationId: row.id, startupId: row.startupId, companyName, storedCity: row.city,
      fullAddress: addr, precision: row.precision,
      preFilteredNonNcr: stats.skippedNonNcr ?? false,
      cacheHit: false, resolved,
      lat: geocodeResult?.latitude ?? null,
      lng: geocodeResult?.longitude ?? null,
      provider: stats.provider ?? null,
      externalCalls: stats.externalCallsMade ?? 0,
      transientRetries: stats.retriesUsed ?? 0,
      rejectedByVerification: (stats.rejectedByVerification ?? false) || categoryRejected,
      categoryRejected,
      withinNcr,
      category: geocodeResult?.category ?? null,
      variantsTriedCount: variants.length,
      queriesTriedLabels: variants.map(v => `${v.label}${v.strictType ? "†" : ""}`),
      error,
      durationMs: Date.now() - rowStart,
      dbWritten,
    };
  });

  const geocodeDurationMs = Date.now() - geocodeStart;

  // ── Sync radar flags (write mode) ─────────────────────────────────────
  let markerChanges = 0;
  if (isWrite) {
    const startupIds = Array.from(new Set(results.filter(r => r.dbWritten).map(r => r.startupId)));
    for (const sid of startupIds) {
      const flags = await syncRadarFlags(sid);
      if (flags.eligible > 0) markerChanges++;
    }
    if (markerChanges > 0) await invalidateStartupRadarCache();
  }

  // ── Per-company results ───────────────────────────────────────────────
  console.log("\n  ── PER-COMPANY RESULTS ──");
  for (const r of results) {
    const icon = r.preFilteredNonNcr ? "○" : r.resolved ? "✓" : "✗";
    const status = r.cacheHit
      ? `CACHE HIT [${r.provider}]`
      : r.preFilteredNonNcr
      ? `SKIPPED (pre-filter: city "${r.storedCity}" is non-NCR)`
      : r.resolved
      ? `RESOLVED [${r.provider}] lat=${r.lat?.toFixed(5)} lng=${r.lng?.toFixed(5)} inNcr=${r.withinNcr} cat=${r.category}`
      : `UNRESOLVED${r.rejectedByVerification ? " [verification rejected]" : ""}${r.error ? ` [${r.error.slice(0, 80)}]` : ""}`;

    console.log(`\n  ${icon} ${r.companyName} [${r.precision}]`);
    console.log(`    ${status}`);
    console.log(`    address : ${r.fullAddress.slice(0, 110)}`);
    console.log(`    calls=${r.externalCalls} retries=${r.transientRetries} duration=${r.durationMs}ms`);
    console.log(`    variants tried (${r.variantsTriedCount}): ${r.queriesTriedLabels.join(" → ")}`);
    if (r.dbWritten) console.log(`    ✓ DB written (${isWrite ? "write mode" : "preview"})`);
  }

  // ── Metrics ───────────────────────────────────────────────────────────
  const totalRows = results.length;
  const cacheHits = results.filter(r => r.cacheHit).length;
  const skipped = results.filter(r => r.preFilteredNonNcr).length;
  const resolvedFresh = results.filter(r => r.resolved && !r.cacheHit).length;
  const resolvedTotal = results.filter(r => r.resolved).length;
  const unresolved = totalRows - resolvedTotal - skipped;
  const providerCalls = results.reduce((s, r) => s + r.externalCalls, 0);
  const retriesTotal = results.reduce((s, r) => s + r.transientRetries, 0);
  const falsePos = results.filter(r => r.rejectedByVerification).length;
  const photonResolved = results.filter(r => r.resolved && r.provider === "photon").length;
  const mmiResolved = results.filter(r => r.resolved && r.provider === "mapmyindia").length;

  console.log("\n  ── METRICS SUMMARY ──");
  console.log(`  Companies tested              : ${totalRows}`);
  console.log(`  ─────────────────────────────────────────`);
  console.log(`  Resolved (total)              : ${resolvedTotal}`);
  console.log(`    ↳ from cache                : ${cacheHits}`);
  console.log(`    ↳ fresh (provider call)     : ${resolvedFresh}`);
  console.log(`      ↳ via Photon              : ${photonResolved}`);
  console.log(`      ↳ via MapmyIndia          : ${mmiResolved}`);
  console.log(`  Unresolved (provider gap)     : ${unresolved}`);
  console.log(`  Skipped (non-NCR pre-filter)  : ${skipped}`);
  console.log(`  ─────────────────────────────────────────`);
  console.log(`  External provider calls       : ${providerCalls}`);
  console.log(`  Transient retries             : ${retriesTotal}`);
  console.log(`  False-positive rejections     : ${falsePos}`);
  console.log(`  ─────────────────────────────────────────`);
  console.log(`  DB writes (location rows)     : ${isWrite ? results.filter(r => r.dbWritten).length : "0 (preview)"}`);
  console.log(`  Radar marker changes          : ${isWrite ? markerChanges : "N/A (preview)"}`);
  console.log(`  Radar cache invalidated       : ${isWrite && markerChanges > 0 ? "YES (once)" : "NO"}`);
  console.log(`  ─────────────────────────────────────────`);
  console.log(`  Geocode duration              : ${geocodeDurationMs} ms`);
  console.log(`  Total test duration           : ${Date.now() - runStart} ms`);

  // ── Safety checks ─────────────────────────────────────────────────────
  const [afterJobs, afterStartups, radarEligibleAfter] = await Promise.all([
    prisma.job.count(),
    prisma.startup.count(),
    prisma.startupLocation.count({ where: { isRadarEligible: true } }),
  ]);

  console.log("\n  ── SAFETY CHECKS ──");
  const jobsOk = afterJobs === totalJobs;
  const startupsOk = afterStartups === totalStartups;
  const noCentroid = results.every(r => !r.resolved || r.withinNcr === true);
  const noFalsePos = falsePos === 0;

  console.log(`  jobs unchanged                : ${jobsOk ? "YES ✓" : `NO ✗ (was ${totalJobs}, now ${afterJobs})`}`);
  console.log(`  startups unchanged            : ${startupsOk ? "YES ✓" : `NO ✗ (was ${totalStartups}, now ${afterStartups})`}`);
  console.log(`  all resolved within NCR       : ${noCentroid ? "YES ✓" : "NO ✗ — review markers"}`);
  console.log(`  false-positive rejections = 0 : ${noFalsePos ? "YES ✓" : `NO ✗ — ${falsePos} rejected by verification`}`);
  console.log(`  radar-eligible gain           : +${radarEligibleAfter - radarEligibleBefore} locations`);

  // ── Verdict ───────────────────────────────────────────────────────────
  console.log("\n  ── VERDICT ──");
  const safe = jobsOk && startupsOk && noCentroid && noFalsePos;
  if (resolvedFresh >= 1 && safe) {
    console.log(`  ✓ At least ${resolvedFresh} genuine NCR resolution(s). Safe to proceed to the full backlog.`);
    console.log(`    Command: npx tsx --env-file=.env scripts/backfill-startup-locations.ts --write --batch 40 --concurrency 4`);
  } else if (resolvedFresh === 0 && safe) {
    console.log(`  ⚠ No fresh resolutions. Photon OSM data may not have these specific buildings indexed.`);
    console.log(`    This is an honest null — not a code failure. The system did not create false coordinates.`);
    console.log(`    Consider: (a) running with MapmyIndia key set, (b) admin manual pin for these companies.`);
  } else {
    console.log(`  ✗ Safety check(s) failed — review above before running the full backlog.`);
  }
  console.log("════════════════════════════════════════════════════════════════");
}

async function shutdown() {
  try { await prisma.$disconnect(); } catch { /* ignore */ }
  try { const r = getRedisClient(); if (r) r.disconnect(); } catch { /* ignore */ }
}

main()
  .catch(err => { console.error("[FATAL]:", err); process.exitCode = 1; })
  .finally(shutdown);
