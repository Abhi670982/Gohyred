#!/usr/bin/env tsx
/**
 * Gohyred Startup Radar — Phase 5E Controlled Address Enrichment Pilot
 *
 * Runs a strictly bounded, 25-startup pilot on Bucket P1 candidates
 * (startups with existing official websites lacking physical addresses).
 *
 * Evidence hierarchy:
 *   Tier 1: Website discovery (JSON-LD PostalAddress, /contact, /locations)
 *   Tier 2: Google Places Text Search (New) with deterministic scoring
 *   Tier 3: Geocoding via Nominatim / India geocoder with discriminator corroboration
 *
 * Usage:
 *   npx tsx scripts/phase-5e-pilot-runner.ts           # Preview / dry-run mode
 *   npx tsx scripts/phase-5e-pilot-runner.ts --write   # Controlled write mode
 */

import "dotenv/config";
import { prisma } from '@/lib/prisma';
import {
  canonicalNcrCity,
  classifyLocationPrecision,
  isRadarEligiblePrecision,
  isStreetLevelAddress,
  isBuildingLevelAddress,
  buildFullAddress,
  isIndiaCountry,
} from '@/lib/startup-radar/address';
import { discoverCompanyOffices } from '@/lib/startup-radar/website-discovery';
import {
  resolveCompanyViaGooglePlaces,
  googleCandidateToOffice,
  HIGH_CONFIDENCE,
  MEDIUM_CONFIDENCE,
} from '@/lib/startup-radar/google-places';
import {
  succeedEnrichment,
  failEnrichment,
  isWithinDelhiNcr,
  getCareerSiteUrlsByCompany,
  type DiscoveredOffice,
} from '@/lib/startup-radar/location-registry';
import { invalidateStartupRadarCache } from '@/lib/startup-radar/cache';

const isWrite = process.argv.includes("--write");

// Exact 25 Selected Pilot Startups from Bucket P1 across NCR cities
const PILOT_STARTUP_NAMES = [
  // Gurugram (8)
  "Practice by Numbers",
  "Essence Interiors",
  "NPS Prism",
  "SteerLean Consulting",
  "Acko",
  "WP Rocket",
  "InstaSpaces Realtech Private Limited",
  "BharatX Genai Private Limited",
  // Delhi (8)
  "SocioLabs",
  "MiM-Essay",
  "Delights Marketing Solutions (DMS)",
  "J.S. Furnishing Pvt.Ltd.",
  "Wildlife SOS",
  "Technology Next",
  "Flexis IT",
  "WWF-India",
  // Noida (6)
  "techcarrot",
  "Tactical Response Automation Pvt. Ltd.",
  "People Tech Group Inc",
  "Experience My India",
  "Stareye Media & Entertainment Private Limited",
  "Hbeonlabs Technologies Private Limited",
  // Faridabad / Other NCR (3)
  "Bauer Bodoni",
  "Farsight Technologies",
  "Vedic Greens",
];

interface PilotBeforeAfter {
  id: string;
  name: string;
  city: string;
  website: string;
  before: {
    address: string | null;
    precision: string;
    latitude: number | null;
    longitude: number | null;
    verified: boolean;
    isRadarEligible: boolean;
    source: string;
  };
  after: {
    address: string | null;
    precision: string;
    latitude: number | null;
    longitude: number | null;
    verified: boolean;
    isRadarEligible: boolean;
    source: string;
    sourceUrl: string | null;
    confidence: number | null;
  };
  result:
    | "VERIFIED_PHYSICAL_ADDRESS"
    | "BUILDING_ONLY"
    | "SECTOR_ONLY"
    | "CITY_ONLY"
    | "NO_ADDRESS_FOUND"
    | "REJECTED_MISMATCH"
    | "NEEDS_ADMIN_REVIEW";
  evidenceSource: "WEBSITE_JSONLD" | "WEBSITE_HTML" | "GOOGLE_PLACES" | "NONE";
  quality: "PASS" | "FAIL" | "REVIEW";
  notes: string;
}

async function runPilot() {
  console.log("===============================================================");
  console.log(`STARTUP RADAR — PHASE 5E CONTROLLED ADDRESS ENRICHMENT PILOT`);
  console.log(`Mode: ${isWrite ? "WRITE (Persist to DB)" : "PREVIEW (Dry-run / Read-only)"}`);
  console.log(`Target: 25 representative startups from Bucket P1`);
  console.log("===============================================================\n");

  const startups = await prisma.startup.findMany({
    where: { name: { in: PILOT_STARTUP_NAMES } },
    select: {
      id: true,
      name: true,
      city: true,
      website: true,
      domain: true,
      location: true,
      latitude: true,
      longitude: true,
      dataSource: true,
      locations: {
        select: {
          id: true,
          address: true,
          streetAddress: true,
          city: true,
          region: true,
          precision: true,
          verified: true,
          isRadarEligible: true,
          latitude: true,
          longitude: true,
          source: true,
          sourceUrl: true,
          confidence: true,
        },
      },
    },
  });

  // Sort according to PILOT_STARTUP_NAMES order
  const startupMap = new Map(startups.map((s) => [s.name, s]));
  const orderedStartups = PILOT_STARTUP_NAMES.map((n) => startupMap.get(n)).filter(
    (s): s is NonNullable<typeof s> => Boolean(s)
  );

  console.log("── SELECTED PILOT CANDIDATES (25) ──");
  console.log("| # | Startup | City | Existing Website | Existing Location | Current Radar Eligible |");
  console.log("| - | ------- | ---- | ---------------- | ----------------- | ---------------------- |");
  orderedStartups.forEach((s, i) => {
    const loc = s.locations[0]?.address || s.location || "<null>";
    const eligible = s.locations.some((l) => l.isRadarEligible);
    console.log(
      `| ${i + 1} | ${s.name} | ${s.city || "NCR"} | ${s.website || s.domain} | ${loc.slice(0, 40)} | ${eligible ? "YES" : "NO"} |`
    );
  });

  const careerByStartup = await getCareerSiteUrlsByCompany(orderedStartups.map((s) => s.name));
  const results: PilotBeforeAfter[] = [];

  let websiteSuccessCount = 0;
  let googlePlacesSuccessCount = 0;
  let noAddressCount = 0;
  let rejectedCount = 0;
  let adminReviewCount = 0;
  let dbRecordsChanged = 0;

  console.log("\n── EXECUTING CONTROLLED ENRICHMENT PIPELINE ──\n");

  for (let idx = 0; idx < orderedStartups.length; idx++) {
    const s = orderedStartups[idx];
    const initialLoc = s.locations.find((l) => l.isRadarEligible) || s.locations[0];
    const website = s.website || s.domain || null;
    const knownCity = canonicalNcrCity(s.city) || s.city || "Delhi NCR";

    console.log(`[${idx + 1}/${orderedStartups.length}] Processing: ${s.name} (${knownCity})`);

    const beforeState: PilotBeforeAfter["before"] = {
      address: initialLoc?.address || s.location || null,
      precision: initialLoc?.precision || "CITY",
      latitude: initialLoc?.latitude || s.latitude || null,
      longitude: initialLoc?.longitude || s.longitude || null,
      verified: initialLoc?.verified || false,
      isRadarEligible: initialLoc?.isRadarEligible || false,
      source: initialLoc?.source || s.dataSource,
    };

    let chosenOffice: DiscoveredOffice | null = null;
    let evidenceSource: PilotBeforeAfter["evidenceSource"] = "NONE";
    let candidateWebsite = website;
    let notes = "";

    // ── Tier 1: Website Discovery (JSON-LD + HTML Contact Pages) ──────────
    const careerUrls = careerByStartup.get(s.name) || null;
    const discovery = await discoverCompanyOffices(s.name, website, careerUrls);

    if (discovery.website) {
      candidateWebsite = discovery.website;
    }

    if (discovery.offices.length > 0) {
      // Find candidate with street-level precision
      for (const off of discovery.offices) {
        const prec = classifyLocationPrecision(off);
        if (isRadarEligiblePrecision(prec)) {
          chosenOffice = off;
          evidenceSource = off.source === "WEBSITE_JSONLD" ? "WEBSITE_JSONLD" : "WEBSITE_HTML";
          websiteSuccessCount++;
          notes = `Discovered via website ${off.source}: ${off.streetAddress || off.address}`;
          break;
        }
      }
    }

    // ── Tier 2: Google Places Fallback ─────────────────────────────────────
    if (!chosenOffice) {
      console.log(`  -> Website yielded 0 physical addresses. Querying Google Places...`);
      const gPlace = await resolveCompanyViaGooglePlaces(s.name, knownCity, candidateWebsite);

      if (gPlace) {
        if (gPlace.confidence >= HIGH_CONFIDENCE) {
          const off = googleCandidateToOffice(gPlace, knownCity);
          const prec = classifyLocationPrecision(off);
          chosenOffice = off;
          evidenceSource = "GOOGLE_PLACES";
          googlePlacesSuccessCount++;
          notes = `Discovered via Google Places (HIGH confidence: ${gPlace.confidence}): ${gPlace.formattedAddress}`;
        } else if (gPlace.confidence >= MEDIUM_CONFIDENCE) {
          const off = googleCandidateToOffice(gPlace, knownCity);
          chosenOffice = off;
          evidenceSource = "GOOGLE_PLACES";
          adminReviewCount++;
          notes = `Google Places MEDIUM confidence (${gPlace.confidence}) -> Queued for Admin Review: ${gPlace.formattedAddress}`;
        } else {
          rejectedCount++;
          notes = `Google Places candidate rejected due to low confidence (${gPlace.confidence}): ${gPlace.displayName}`;
        }
      } else {
        noAddressCount++;
        notes = "No address found via website or Google Places";
      }
    }

    // ── Evaluation & Accuracy Audit ───────────────────────────────────────
    let resultStatus: PilotBeforeAfter["result"] = "NO_ADDRESS_FOUND";
    let qualityStatus: PilotBeforeAfter["quality"] = "FAIL";
    let afterState: PilotBeforeAfter["after"] = {
      address: null,
      precision: "CITY",
      latitude: null,
      longitude: null,
      verified: false,
      isRadarEligible: false,
      source: "WEBSITE_HTML",
      sourceUrl: null,
      confidence: null,
    };

    if (chosenOffice) {
      const prec = classifyLocationPrecision(chosenOffice);
      const isStreetLevel = isRadarEligiblePrecision(prec);
      const full = buildFullAddress({ ...chosenOffice, city: knownCity });

      if (isStreetLevel) {
        if (isBuildingLevelAddress(full) || isStreetLevelAddress(full)) {
          resultStatus = "VERIFIED_PHYSICAL_ADDRESS";
          qualityStatus = "PASS";
        } else {
          resultStatus = "BUILDING_ONLY";
          qualityStatus = "REVIEW";
        }
      } else if (prec === "REGION" || prec === "POSTAL_CODE") {
        resultStatus = "SECTOR_ONLY";
        qualityStatus = "FAIL";
      } else {
        resultStatus = "CITY_ONLY";
        qualityStatus = "FAIL";
      }

      if (notes.includes("Admin Review")) {
        resultStatus = "NEEDS_ADMIN_REVIEW";
        qualityStatus = "REVIEW";
      }

      // If write mode is enabled, persist via succeedEnrichment
      if (isWrite) {
        const summary = await succeedEnrichment(s.id, [chosenOffice], candidateWebsite);
        if (summary.locationsStored > 0) {
          dbRecordsChanged++;
        }
        // Query updated record
        const updated = await prisma.startupLocation.findFirst({
          where: { startupId: s.id },
          orderBy: { createdAt: "desc" },
        });
        if (updated) {
          afterState = {
            address: updated.address,
            precision: updated.precision,
            latitude: updated.latitude,
            longitude: updated.longitude,
            verified: updated.verified,
            isRadarEligible: updated.isRadarEligible,
            source: updated.source,
            sourceUrl: updated.sourceUrl,
            confidence: updated.confidence,
          };
        }
      } else {
        // Preview mode projection
        afterState = {
          address: isStreetLevel ? full : null,
          precision: prec,
          latitude: null, // Geocoded only on write
          longitude: null,
          verified: isStreetLevel,
          isRadarEligible: isStreetLevel,
          source: chosenOffice.source,
          sourceUrl: chosenOffice.sourceUrl || null,
          confidence: chosenOffice.source === "GOOGLE_PLACES" ? 0.85 : 0.95,
        };
      }
    } else {
      if (isWrite) {
        await failEnrichment(s.id, "NO_OFFICE_FOUND", "No verified physical office address found during Phase 5E pilot");
      }
    }

    console.log(`  -> Result: ${resultStatus} [Quality: ${qualityStatus}] (${evidenceSource})`);
    console.log(`     Evidence: ${afterState.address || "null"}\n`);

    results.push({
      id: s.id,
      name: s.name,
      city: knownCity,
      website: candidateWebsite || website || "null",
      before: beforeState,
      after: afterState,
      result: resultStatus,
      evidenceSource,
      quality: qualityStatus,
      notes,
    });
  }

  if (isWrite && dbRecordsChanged > 0) {
    await invalidateStartupRadarCache();
  }

  // ── Print Comprehensive Summary Tables ──────────────────────────────────
  console.log("===============================================================");
  console.log("PHASE 5E PILOT — BEFORE / AFTER COMPARISON TABLE");
  console.log("===============================================================");
  console.log(
    "| # | Startup | City | Before Addr | After Addr | Precision | Radar Eligible | Source | Result | Quality |"
  );
  console.log(
    "| - | ------- | ---- | ----------- | ---------- | --------- | -------------- | ------ | ------ | ------- |"
  );
  results.forEach((r, i) => {
    const beforeAddr = (r.before.address || "null").slice(0, 20);
    const afterAddr = (r.after.address || "null").slice(0, 30);
    console.log(
      `| ${i + 1} | ${r.name.slice(0, 22)} | ${r.city} | ${beforeAddr} | ${afterAddr} | ${r.after.precision} | ${r.after.isRadarEligible ? "YES" : "NO"} | ${r.evidenceSource} | ${r.result} | ${r.quality} |`
    );
  });

  const verifiedPhysicalCount = results.filter((r) => r.result === "VERIFIED_PHYSICAL_ADDRESS").length;
  const buildingOnlyCount = results.filter((r) => r.result === "BUILDING_ONLY").length;
  const sectorOnlyCount = results.filter((r) => r.result === "SECTOR_ONLY").length;
  const cityOnlyCount = results.filter((r) => r.result === "CITY_ONLY").length;
  const noAddressResCount = results.filter((r) => r.result === "NO_ADDRESS_FOUND").length;
  const adminReviewResCount = results.filter((r) => r.result === "NEEDS_ADMIN_REVIEW").length;
  const rejectedResCount = results.filter((r) => r.result === "REJECTED_MISMATCH").length;

  const physicalAddressSuccessRate = ((verifiedPhysicalCount / results.length) * 100).toFixed(1);

  console.log("\n===============================================================");
  console.log("ACCURACY AUDIT & SUCCESS METRICS");
  console.log("===============================================================");
  console.log(`Total Processed:                     ${results.length}`);
  console.log(`Verified Physical Addresses:         ${verifiedPhysicalCount} (${physicalAddressSuccessRate}%)`);
  console.log(`Building / Complex Only:             ${buildingOnlyCount}`);
  console.log(`Sector / Locality Only:              ${sectorOnlyCount}`);
  console.log(`City Only:                           ${cityOnlyCount}`);
  console.log(`No Address Found:                    ${noAddressResCount}`);
  console.log(`Admin Review Required:               ${adminReviewResCount}`);
  console.log(`Rejected Mismatch:                   ${rejectedResCount}`);
  console.log(`---------------------------------------------------------------`);
  console.log(`Website-Derived Successes:           ${websiteSuccessCount}`);
  console.log(`Google Places Successes:             ${googlePlacesSuccessCount}`);
  console.log(`Database Records Changed:            ${dbRecordsChanged}`);
  console.log(`Database Records Untouched:          ${results.length - dbRecordsChanged}`);
  console.log("===============================================================\n");
}

runPilot().finally(() => prisma.$disconnect());
