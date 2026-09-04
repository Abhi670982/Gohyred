#!/usr/bin/env tsx
/**
 * Startup Radar — Read-Only Geographic Forensic Audit
 *
 * READ-ONLY: does not modify any data.
 *
 * 1. Loads every Startup record
 * 2. Validates lat/lng (finite, in-range, lat/lng inversion heuristic)
 * 3. Classifies each record inside/outside the product's Delhi NCR scope
 *    (union of the existing per-city REGIONS bounds in constants.ts)
 * 4. For every out-of-region / suspicious record, traces source jobs
 *    (by normalizedCompany) and prints job locations + sources
 * 5. Prints summary counts for the final report
 */

import { prisma } from "../src/lib/prisma";
import { normalizeCompanyName } from "../src/lib/startup-radar/company-normalizer";

// ── The product's existing geographic scope (from src/lib/startup-radar/constants.ts) ──
// Format: [southLat, westLng, northLat, eastLng]
export const DELHI_NCR_BOUNDS: [number, number, number, number] = [28.20, 76.80, 28.90, 77.60];

const KNOWN_CITIES: { name: string; lat: number; lng: number }[] = [
  { name: "Delhi", lat: 28.6139, lng: 77.2090 },
  { name: "New Delhi", lat: 28.6139, lng: 77.2090 },
  { name: "Gurugram", lat: 28.4595, lng: 77.0266 },
  { name: "Gurgaon", lat: 28.4595, lng: 77.0266 },
  { name: "Noida", lat: 28.5355, lng: 77.3910 },
  { name: "Greater Noida", lat: 28.4744, lng: 77.5040 },
  { name: "Faridabad", lat: 28.4089, lng: 77.3178 },
  { name: "Ghaziabad", lat: 28.6692, lng: 77.4538 },
  { name: "Bangalore", lat: 12.9716, lng: 77.5946 },
  { name: "Bengaluru", lat: 12.9716, lng: 77.5946 },
  { name: "Chennai", lat: 13.0827, lng: 80.2707 },
  { name: "Hyderabad", lat: 17.3850, lng: 78.4867 },
  { name: "Pune", lat: 18.5204, lng: 73.8567 },
  { name: "Mumbai", lat: 19.0760, lng: 72.8777 },
  { name: "Kochi", lat: 9.9312, lng: 76.2673 },
  { name: "Kolkata", lat: 22.5726, lng: 88.3639 },
  { name: "Ahmedabad", lat: 23.0225, lng: 72.5714 },
  { name: "Jaipur", lat: 26.9124, lng: 75.7873 },
  { name: "Chandigarh", lat: 30.7333, lng: 76.7794 },
  { name: "Lucknow", lat: 26.8467, lng: 80.9462 },
];

export function isInsideDelhiNcr(lat: number, lng: number): boolean {
  const [south, west, north, east] = DELHI_NCR_BOUNDS;
  return lat >= south && lat <= north && lng >= west && lng <= east;
}

export function isValidCoord(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/** Heuristic: swapped coords place the point outside India entirely. */
export function looksSwapped(lat: number, lng: number): boolean {
  // India lats are positive (~6-38), lngs ~68-98. If swapped, lat would be
  // negative or huge, or lng would be a small positive number (6-38).
  return (
    (lat < 0 || lng > 100 || lng < 60) &&
    lat <= 40 && lat >= 0 && lng >= 0 && lng <= 100
  );
}

function nearestKnownCity(lat: number, lng: number): string | null {
  let best: string | null = null;
  let bestDist = Infinity;
  for (const c of KNOWN_CITIES) {
    const d = Math.hypot(c.lat - lat, c.lng - lng);
    if (d < bestDist) {
      bestDist = d;
      best = c.name;
    }
  }
  // ~1.5 degrees ≈ 165km — enough to identify the closest metro
  return bestDist < 1.5 ? best : null;
}

async function main() {
  console.log("╔═══════════════════════════════════════════════════════════════╗");
  console.log("║  STARTUP RADAR — GEOGRAPHIC FORENSIC AUDIT (READ-ONLY)        ║");
  console.log("╚═══════════════════════════════════════════════════════════════╝");
  console.log(`\nAllowed bounds (product scope): lat ${DELHI_NCR_BOUNDS[0]}–${DELHI_NCR_BOUNDS[2]}, lng ${DELHI_NCR_BOUNDS[1]}–${DELHI_NCR_BOUNDS[3]}`);

  const startups = await prisma.startup.findMany({
    orderBy: { createdAt: "desc" },
  });

  console.log(`\nTotal Startup records: ${startups.length}`);

  const withCoords = startups.filter(s => s.latitude != null && s.longitude != null);
  const withoutCoords = startups.filter(s => s.latitude == null || s.longitude == null);
  console.log(`With coordinates: ${withCoords.length}`);
  console.log(`Without coordinates: ${withoutCoords.length}`);

  const invalid: any[] = [];
  const outOfRegion: any[] = [];
  const inRegion: any[] = [];
  const noCoords: any[] = [];

  for (const s of startups) {
    if (s.latitude == null || s.longitude == null) {
      noCoords.push(s);
      continue;
    }
    const lat = s.latitude;
    const lng = s.longitude;
    if (!isValidCoord(lat, lng) || looksSwapped(lat, lng)) {
      invalid.push(s);
      continue;
    }
    if (isInsideDelhiNcr(lat, lng)) {
      inRegion.push(s);
    } else {
      outOfRegion.push(s);
    }
  }

  console.log(`\n─────────────────────────────────────────────────────────────`);
  console.log(`SUMMARY`);
  console.log(`─────────────────────────────────────────────────────────────`);
  console.log(`Inside allowed region: ${inRegion.length}`);
  console.log(`OUTSIDE allowed region: ${outOfRegion.length}`);
  console.log(`Invalid/swapped coordinates: ${invalid.length}`);
  console.log(`Missing coordinates: ${noCoords.length}`);

  // ── Out-of-region details with source-job trace ─────────────────────────
  if (outOfRegion.length > 0) {
    console.log(`\n─────────────────────────────────────────────────────────────`);
    console.log(`OUT-OF-REGION STARTUPS (${outOfRegion.length})`);
    console.log(`─────────────────────────────────────────────────────────────`);

    for (const s of outOfRegion) {
      const lat = s.latitude!, lng = s.longitude!;
      const near = nearestKnownCity(lat, lng);
      const normalized = normalizeCompanyName(s.name);

      // Trace source jobs
      const jobs = await prisma.job.findMany({
        where: { normalizedCompany: normalized },
        select: {
          id: true, title: true, location: true, city: true, country: true,
          isRemote: true, source: true, isActive: true, postedAtDate: true,
        },
        orderBy: { fetchedAt: "desc" },
        take: 20,
      });

      const activeJobs = jobs.filter(j => j.isActive);
      const jobLocations = Array.from(new Set(activeJobs.map(j => j.location).filter(Boolean))) as string[];
      const jobCities = Array.from(new Set(activeJobs.map(j => j.city).filter(Boolean))) as string[];
      const sources = Array.from(new Set(jobs.map(j => j.source).filter(Boolean))) as string[];

      console.log(`\n◆ ${s.name}  (id=${s.id})`);
      console.log(`    slug: ${s.slug} | city: ${s.city || "—"} | location: ${s.location || "—"} | area: ${s.area || "—"}`);
      console.log(`    lat: ${lat} | lng: ${lng} | nearest metro: ${near || "none within 165km"}`);
      console.log(`    activeJobCount: ${s.activeJobCount} | verified: ${s.verified} | dataSource: ${s.dataSource}`);
      console.log(`    createdAt: ${s.createdAt.toISOString()}`);
      console.log(`    source jobs found: ${jobs.length} (active: ${activeJobs.length})`);
      console.log(`    job locations: ${JSON.stringify(jobLocations.slice(0, 8))}`);
      console.log(`    job cities: ${JSON.stringify(jobCities.slice(0, 8))}`);
      console.log(`    job sources: ${JSON.stringify(sources)}`);
      for (const j of activeJobs.slice(0, 5)) {
        console.log(`      - [${j.source}] "${j.title}" | loc="${j.location || ""}" city="${j.city || ""}" remote=${j.isRemote} active=${j.isActive}`);
      }
    }
  }

  // ── Invalid coordinate details ──────────────────────────────────────────
  if (invalid.length > 0) {
    console.log(`\n─────────────────────────────────────────────────────────────`);
    console.log(`INVALID / SWAPPED COORDINATES (${invalid.length})`);
    console.log(`─────────────────────────────────────────────────────────────`);
    for (const s of invalid) {
      console.log(`◆ ${s.name} (id=${s.id}) | lat=${s.latitude} lng=${s.longitude} | city=${s.city || "—"} | location=${s.location || "—"}`);
    }
  }

  // ── Radar-eligible dataset view (what the API currently returns) ────────
  console.log(`\n─────────────────────────────────────────────────────────────`);
  console.log(`RADAR-ELIGIBLE DATASET (verified OR dataSource=crawler, activeJobCount>0)`);
  console.log(`─────────────────────────────────────────────────────────────`);
  const radarEligible = startups.filter(
    (s) => (s.verified || s.dataSource === "crawler") && s.activeJobCount > 0
  );
  const eligibleWithCoords = radarEligible.filter(s => s.latitude != null && s.longitude != null);
  const eligibleOut = radarEligible.filter(s =>
    s.latitude != null && s.longitude != null &&
    !isInsideDelhiNcr(s.latitude!, s.longitude!)
  );
  const eligibleInvalid = radarEligible.filter(s =>
    s.latitude != null && s.longitude != null &&
    (!isValidCoord(s.latitude!, s.longitude!) || looksSwapped(s.latitude!, s.longitude!))
  );
  const eligibleMissing = radarEligible.filter(s => s.latitude == null || s.longitude == null);
  console.log(`Radar-eligible total: ${radarEligible.length}`);
  console.log(`  with coordinates: ${eligibleWithCoords.length}`);
  console.log(`  OUT OF REGION: ${eligibleOut.length}`);
  console.log(`  invalid/swapped: ${eligibleInvalid.length}`);
  console.log(`  missing coords: ${eligibleMissing.length}`);

  console.log(`\n\nAUDIT COMPLETE (read-only — no data modified)`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});