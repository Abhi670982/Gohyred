#!/usr/bin/env tsx
/**
 * Startup Radar — Geographic Data Cleanup (idempotent, auditable)
 *
 * Fixes the "Delhi 6 Mattress World" coordinate poisoning: every out-of-region
 * Startup Radar record was geocoded to a Bangalore mattress shop because
 * Nominatim returns it for the query "Delhi, India". Applies the permanent
 * geo rules from src/lib/startup-radar/geography.ts:
 *
 *   1. activeJobCount is recomputed NCR-SCOPED — only active Delhi NCR jobs
 *      count. Global companies with zero NCR presence (OpenAI, Canva, …) drop
 *      to 0 and leave the Radar dataset naturally.
 *   2. Out-of-region coordinates are corrected to trusted NCR city
 *      coordinates WHEN the record has active Delhi NCR jobs; otherwise the
 *      coordinates are cleared to NULL (never guess / never keep a poisoned
 *      marker).
 *   3. Records with no coordinates but a SPECIFIC NCR city (Delhi, Gurugram,
 *      Noida, Faridabad, Ghaziabad) AND active NCR jobs are backfilled with
 *      deterministic city coordinates (Category B recovery). The generic
 *      "Delhi NCR" label is left untouched (ambiguous — Category D).
 *
 * SAFETY:
 *   - No deletions. Jobs, companies and Startup records are all preserved.
 *   - Idempotent: re-running converges to the same state.
 *   - Deterministic coordinates (hash-seeded jitter) — markers never move
 *     between runs.
 *   - Cache invalidated exactly once at the end.
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/cleanup-radar-geo.ts
 *   npx tsx --env-file=.env scripts/cleanup-radar-geo.ts --dry-run
 */

import { prisma } from "../src/lib/prisma";
import { normalizeCompanyName } from "../src/lib/startup-radar/company-normalizer";
import {
  STARTUP_RADAR_BOUNDS,
  isPointInStartupRadarRegion,
  isValidCoordinate,
  isDelhiNcrLocationString,
  getCityCoordinates,
  jitterCityCoordinates,
} from "../src/lib/startup-radar/geography";
import { invalidateStartupRadarCache } from "../src/lib/startup-radar/cache";
import { getActiveJobWhereClause } from "../src/lib/job-freshness";

const DRY_RUN = process.argv.includes("--dry-run");

function inRegion(lat: number | null, lng: number | null): boolean {
  return lat != null && lng != null && isPointInStartupRadarRegion(lat, lng);
}

function isSpecificNcrCity(city: string | null | undefined): boolean {
  if (!city) return false;
  const key = city.toLowerCase().trim();
  if (key === "delhi ncr") return false; // generic/ambiguous label
  return getCityCoordinates(city) !== null;
}

async function main() {
  console.log("═══════════════════════════════════════════════════════════════");
  console.log(`  STARTUP RADAR — GEOGRAPHIC CLEANUP (${DRY_RUN ? "DRY-RUN" : "WRITE"})`);
  console.log("═══════════════════════════════════════════════════════════════");
  console.log(`  Allowed region: lat ${STARTUP_RADAR_BOUNDS[0]}–${STARTUP_RADAR_BOUNDS[2]}, lng ${STARTUP_RADAR_BOUNDS[1]}–${STARTUP_RADAR_BOUNDS[3]}\n`);

  const startups = await prisma.startup.findMany({
    select: {
      id: true, name: true, city: true, location: true, area: true,
      latitude: true, longitude: true, activeJobCount: true, dataSource: true, verified: true,
    },
  });
  console.log(`Total startup records: ${startups.length}`);

  // ── Step 0: NCR-scoped activeJobCount map ──────────────────────────────
  const activeJobClause = getActiveJobWhereClause();
  const activeJobs = await prisma.job.findMany({
    where: activeJobClause,
    select: { normalizedCompany: true, location: true, city: true },
  });

  const ncrJobCountByCompany = new Map<string, number>();
  for (const job of activeJobs) {
    if (!isDelhiNcrLocationString(job.location) && !isDelhiNcrLocationString(job.city)) continue;
    const key = normalizeCompanyName(job.normalizedCompany);
    if (key) ncrJobCountByCompany.set(key, (ncrJobCountByCompany.get(key) || 0) + 1);
  }

  const getNcrCount = (startup: { name: string }): number =>
    ncrJobCountByCompany.get(normalizeCompanyName(startup.name)) || 0;

  // ── Step 1: fix out-of-region / invalid coordinates ────────────────────
  let corrected = 0;       // out-of-region → NCR city coords (has evidence)
  let nulled = 0;          // out-of-region → NULL (no NCR evidence)
  const updates: Array<{ id: string; data: any }> = [];

  const outOfRegionRecords: string[] = [];

  for (const s of startups) {
    if (s.latitude == null || s.longitude == null) continue;

    if (inRegion(s.latitude, s.longitude)) continue;

    outOfRegionRecords.push(`${s.name} | city=${s.city} | (${s.latitude}, ${s.longitude})`);

    const hasNcrJobs = getNcrCount(s) > 0;
    if (hasNcrJobs) {
      const cityCoords = getCityCoordinates(s.city);
      if (cityCoords) {
        const jittered = jitterCityCoordinates(cityCoords, s.id);
        updates.push({ id: s.id, data: { latitude: jittered.lat, longitude: jittered.lng } });
        corrected++;
      } else {
        updates.push({ id: s.id, data: { latitude: null, longitude: null } });
        nulled++;
      }
    } else {
      updates.push({ id: s.id, data: { latitude: null, longitude: null } });
      nulled++;
    }
  }

  console.log(`\n── Out-of-region / invalid coordinate records: ${outOfRegionRecords.length}`);
  for (const r of outOfRegionRecords) console.log(`   ✗ ${r}`);
  console.log(`   → corrected to NCR city coords (has NCR jobs): ${corrected}`);
  console.log(`   → coordinates cleared (no NCR job evidence): ${nulled}`);

  // ── Step 2: backfill specific-city records missing coordinates ─────────
  let backfilled = 0;
  const backfillTargets = startups.filter(
    (s) => (s.latitude == null || s.longitude == null) && isSpecificNcrCity(s.city) && getNcrCount(s) > 0
  );
  for (const s of backfillTargets) {
    const cityCoords = getCityCoordinates(s.city)!;
    const jittered = jitterCityCoordinates(cityCoords, s.id);
    updates.push({ id: s.id, data: { latitude: jittered.lat, longitude: jittered.lng } });
    backfilled++;
  }
  console.log(`\n── Backfilled specific-city records (missing coords + NCR jobs): ${backfilled}`);

  // ── Step 3: NCR-scoped activeJobCount refresh ──────────────────────────
  let countsChanged = 0;
  for (const s of startups) {
    const newCount = getNcrCount(s);
    if (s.activeJobCount !== newCount) {
      updates.push({ id: s.id, data: { activeJobCount: newCount } });
      countsChanged++;
    }
  }
  console.log(`\n── activeJobCount updates (NCR-scoped): ${countsChanged}`);

  // ── Step 4: apply (batched) ────────────────────────────────────────────
  if (DRY_RUN) {
    console.log("\n[DRY-RUN] No writes performed.");
  } else {
    // Merge updates per record (last write wins per field)
    const merged = new Map<string, any>();
    for (const u of updates) {
      merged.set(u.id, { ...(merged.get(u.id) || {}), ...u.data });
    }
    const entries = Array.from(merged.entries());
    // Small parallel batches (no wrapping transaction — each update is atomic
    // and the script is idempotent, so a mid-run failure is safe to re-run).
    const BATCH = 25;
    for (let i = 0; i < entries.length; i += BATCH) {
      const batch = entries.slice(i, i + BATCH);
      await Promise.all(
        batch.map(([id, data]) => prisma.startup.update({ where: { id }, data }))
      );
    }
    console.log(`\nApplied ${entries.length} updates in batches.`);
  }

  // ── Step 5: cache invalidation (exactly once) ──────────────────────────
  if (!DRY_RUN) {
    await invalidateStartupRadarCache();
    console.log("Startup Radar cache invalidated (L1 memory + L2 Redis).");
  }

  // ── Step 6: final verification (read-back) ─────────────────────────────
  const after = await prisma.startup.findMany({
    select: { id: true, name: true, city: true, latitude: true, longitude: true, activeJobCount: true },
  });
  const withCoords = after.filter(s => s.latitude != null && s.longitude != null);
  const outRegion = withCoords.filter(s => !inRegion(s.latitude, s.longitude));
  const invalid = withCoords.filter(s => !isValidCoordinate(s.latitude, s.longitude));
  const radarEligible = after.filter(s => s.activeJobCount > 0);
  const radarOutRegion = radarEligible.filter(s =>
    s.latitude != null && s.longitude != null && !inRegion(s.latitude, s.longitude)
  );

  console.log("\n═══════════════════════════════════════════════════════════════");
  console.log("  POST-CLEANUP VERIFICATION");
  console.log("═══════════════════════════════════════════════════════════════");
  console.log(`  Total records:              ${after.length}`);
  console.log(`  With coordinates:           ${withCoords.length}`);
  console.log(`  Missing coordinates:        ${after.length - withCoords.length}`);
  console.log(`  Out-of-region (any):        ${outRegion.length}`);
  console.log(`  Invalid coordinates:        ${invalid.length}`);
  console.log(`  Radar-eligible (count>0):   ${radarEligible.length}`);
  console.log(`  Radar-eligible out-of-region: ${radarOutRegion.length}`);
  if (outRegion.length > 0) {
    for (const s of outRegion) console.log(`    ✗ ${s.name} (${s.latitude}, ${s.longitude})`);
  }

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});