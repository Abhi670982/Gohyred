#!/usr/bin/env tsx
/**
 * Google Places — 5-Company Controlled Test
 *
 * Tests the Google Places company-location resolver against exactly 5 NCR
 * companies. Does NOT run the full enrichment drain. Does NOT touch the
 * existing enrichment queue state.
 *
 * Measures per company:
 *   - Google Places candidate found?
 *   - Candidate address + coordinates
 *   - Confidence + label (HIGH/MEDIUM/LOW)
 *   - India? Delhi NCR?
 *   - API calls made
 *   - Cache hit?
 *   - Would be saved? (HIGH or MEDIUM confidence)
 *   - Would be Radar-eligible? (based on NCR + precision)
 *
 * In --write mode: actually persists HIGH-confidence results as StartupLocation
 * rows and calls syncRadarFlags. MEDIUM confidence rows are stored but flagged
 * NEEDS_ADMIN_REVIEW.
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/google-places-5company-test.ts
 *   npx tsx --env-file=.env scripts/google-places-5company-test.ts --write
 */
import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import {
  resolveCompanyViaGooglePlaces,
  googleCandidateToOffice,
  getGooglePlacesConfig,
  HIGH_CONFIDENCE,
  MEDIUM_CONFIDENCE,
} from "../src/lib/startup-radar/google-places";
import { isWithinDelhiNcr, syncRadarFlags, succeedEnrichment } from "../src/lib/startup-radar/location-registry";
import { isRadarEligiblePrecision, classifyLocationPrecision } from "../src/lib/startup-radar/address";
import { invalidateStartupRadarCache } from "../src/lib/startup-radar/cache";
import { getRedisClient } from "../src/lib/redis";

const isWrite = process.argv.includes("--write");

// ── Target companies ──────────────────────────────────────────────────────
// Well-known NCR companies with physical offices — chosen because they span
// different cities (Delhi, Gurugram, Noida) and different confidence levels.
const TARGETS = [
  { name: "Policybazaar", city: "Gurugram" },
  { name: "PlanetSpark", city: "Gurugram" },
  { name: "HCL Technologies", city: "Noida" },
  { name: "Paytm", city: "Noida" },
  { name: "Zomato", city: "Gurugram" },
];

async function main() {
  console.log("═".repeat(68));
  console.log("  GOOGLE PLACES — 5-COMPANY CONTROLLED TEST");
  console.log("═".repeat(68));

  const cfg = getGooglePlacesConfig();
  console.log(`\n  Config:`);
  console.log(`    GOOGLE_PLACES_API_KEY  : ${cfg.enabled ? "SET ✓" : "NOT SET — all calls return null"}`);
  console.log(`    HIGH confidence threshold : ${cfg.highConfidenceThreshold}`);
  console.log(`    MEDIUM confidence threshold: ${cfg.mediumConfidenceThreshold}`);
  console.log(`    Positive cache TTL       : ${cfg.positiveCacheDays} days`);
  console.log(`    Negative cache TTL       : ${cfg.negativeCacheDays} days`);
  console.log(`    Mode                     : ${isWrite ? "WRITE" : "preview (no DB writes)"}`);

  if (!cfg.enabled) {
    console.log("\n  ⚠  GOOGLE_PLACES_API_KEY is not set.");
    console.log("     Set it in .env and re-run to test live API calls.");
    console.log("     Proceeding with cache-only run (all results will be null).\n");
  }

  const jobsBefore = await prisma.job.count();
  const radarBefore = await prisma.startupLocation.count({ where: { isRadarEligible: true } });
  console.log(`\n  Baseline: ${jobsBefore} jobs | ${radarBefore} radar-eligible locations`);

  type Result = {
    company: string;
    city: string | null;
    candidateFound: boolean;
    address: string | null;
    lat: number | null;
    lng: number | null;
    confidence: number | null;
    label: "HIGH" | "MEDIUM" | "LOW" | null;
    inIndia: boolean;
    inNcr: boolean;
    apiCalls: number;
    cacheHit: boolean;
    queriesTried: string[];
    wouldSave: boolean;
    wouldBeRadarEligible: boolean;
    dbWritten: boolean;
    scoreBreakdown: Record<string, number>;
    error: string | null;
  };

  const results: Result[] = [];

  console.log("\n  ── RESOLVING ──────────────────────────────────────────────");

  let totalApiCalls = 0;
  let cacheHits = 0;
  let markerChanges = 0;

  for (const target of TARGETS) {
    const stats = { apiCallsMade: 0, cacheHit: false, queriesAttempted: [] as string[] };

    let candidate = null;
    let error: string | null = null;

    try {
      candidate = await resolveCompanyViaGooglePlaces(
        target.name,
        target.city,
        null, // no known website for this test
        { stats }
      );
    } catch (err: any) {
      error = err?.message || String(err);
    }

    totalApiCalls += stats.apiCallsMade;
    if (stats.cacheHit) cacheHits++;

    const inNcr = candidate ? isWithinDelhiNcr(candidate.latitude, candidate.longitude) : false;
    const inIndia = candidate ? /\bindia\b/i.test(candidate.formattedAddress) : false;
    const wouldSave = candidate !== null && (candidate.confidence >= MEDIUM_CONFIDENCE);

    // Predict Radar eligibility: would require geocoding the address, but
    // Google Places already gives us coords — so we use those directly.
    // The precision comes from classifyLocationPrecision on the parsed office.
    let wouldBeRadarEligible = false;
    if (candidate && inNcr) {
      const office = googleCandidateToOffice(candidate, target.city);
      const precision = classifyLocationPrecision(office);
      wouldBeRadarEligible = isRadarEligiblePrecision(precision) && inNcr;
    }

    let dbWritten = false;

    if (isWrite && candidate && wouldSave) {
      // Look up the startup in DB
      const startup = await prisma.startup.findFirst({
        where: { name: { contains: target.name, mode: "insensitive" } },
        select: { id: true, name: true },
      });

      if (startup) {
        const office = googleCandidateToOffice(candidate, target.city);
        const summary = await succeedEnrichment(startup.id, [office], null);
        if (candidate.confidence < HIGH_CONFIDENCE && summary.radarEligible === 0) {
          await prisma.startupLocationEnrichment
            .update({ where: { startupId: startup.id }, data: { adminState: "NEEDS_ADMIN_REVIEW" } })
            .catch(() => {});
        }
        if (summary.radarEligible > 0) markerChanges++;
        dbWritten = true;
      }
    }

    const r: Result = {
      company: target.name,
      city: target.city,
      candidateFound: candidate !== null,
      address: candidate?.formattedAddress ?? null,
      lat: candidate?.latitude ?? null,
      lng: candidate?.longitude ?? null,
      confidence: candidate?.confidence ?? null,
      label: candidate?.confidenceLabel ?? null,
      inIndia,
      inNcr,
      apiCalls: stats.apiCallsMade,
      cacheHit: stats.cacheHit,
      queriesTried: stats.queriesAttempted,
      wouldSave,
      wouldBeRadarEligible,
      dbWritten,
      scoreBreakdown: candidate?.scoreBreakdown ?? {},
      error,
    };
    results.push(r);

    const icon = r.candidateFound ? (r.inNcr ? "✓" : "⚠") : "✗";
    console.log(`\n  ${icon} ${r.company} (${r.city})`);
    console.log(`    candidateFound : ${r.candidateFound}`);
    if (r.candidateFound) {
      console.log(`    address        : ${r.address}`);
      console.log(`    coords         : ${r.lat?.toFixed(5)}, ${r.lng?.toFixed(5)}`);
      console.log(`    confidence     : ${r.confidence} (${r.label})`);
      console.log(`    score detail   : ${JSON.stringify(r.scoreBreakdown)}`);
      console.log(`    inIndia        : ${r.inIndia} | inNcr: ${r.inNcr}`);
      console.log(`    wouldSave      : ${r.wouldSave} | wouldBeRadarEligible: ${r.wouldBeRadarEligible}`);
    }
    console.log(`    apiCalls       : ${r.apiCalls} | cacheHit: ${r.cacheHit}`);
    console.log(`    queriesTried   : ${r.queriesTried.join(" → ") || "(none)"}`);
    if (r.dbWritten) console.log(`    ✓ DB written`);
    if (r.error) console.log(`    ERROR: ${r.error}`);
  }

  // Invalidate cache if markers changed
  if (isWrite && markerChanges > 0) {
    await invalidateStartupRadarCache();
  }

  // ── Summary ──────────────────────────────────────────────────────────
  const afterRadar = isWrite
    ? await prisma.startupLocation.count({ where: { isRadarEligible: true } })
    : radarBefore;
  const afterJobs = await prisma.job.count();

  console.log("\n  ── SUMMARY ──────────────────────────────────────────────");
  console.log(`  Companies tested           : ${results.length}`);
  console.log(`  Candidates found           : ${results.filter(r => r.candidateFound).length}`);
  console.log(`  HIGH confidence (auto)     : ${results.filter(r => r.label === "HIGH").length}`);
  console.log(`  MEDIUM confidence (review) : ${results.filter(r => r.label === "MEDIUM").length}`);
  console.log(`  In Delhi NCR               : ${results.filter(r => r.inNcr).length}`);
  console.log(`  Would be Radar-eligible    : ${results.filter(r => r.wouldBeRadarEligible).length}`);
  console.log(`  Total API calls            : ${totalApiCalls}`);
  console.log(`  Cache hits                 : ${cacheHits}`);
  console.log(`  DB writes                  : ${results.filter(r => r.dbWritten).length} (${isWrite ? "write mode" : "preview"})`);
  console.log(`  Radar marker gain          : ${isWrite ? `+${afterRadar - radarBefore}` : "N/A (preview)"}`);
  console.log(`  Jobs unchanged             : ${afterJobs === jobsBefore ? "YES ✓" : `NO ✗ (${jobsBefore}→${afterJobs})`}`);
  console.log(`  Radar cache invalidated    : ${isWrite && markerChanges > 0 ? "YES (once)" : "NO"}`);

  console.log("\n  ── FULL RESULT TABLE ─────────────────────────────────────");
  console.log(`  ${"Company".padEnd(20)} ${"Found".padEnd(7)} ${"Conf".padEnd(5)} ${"Label".padEnd(8)} ${"NCR".padEnd(5)} ${"Eligible".padEnd(9)} ${"Calls"}`);
  for (const r of results) {
    console.log(
      `  ${r.company.padEnd(20)} ${String(r.candidateFound).padEnd(7)} ${String(r.confidence ?? "-").padEnd(5)} ${(r.label ?? "-").padEnd(8)} ${String(r.inNcr).padEnd(5)} ${String(r.wouldBeRadarEligible).padEnd(9)} ${r.apiCalls}`
    );
  }
  console.log("═".repeat(68));
}

async function shutdown() {
  await prisma.$disconnect().catch(() => {});
  getRedisClient()?.disconnect();
}

main()
  .catch((err) => { console.error("[FATAL]:", err); process.exitCode = 1; })
  .finally(shutdown);
