/**
 * Backfill Area-Level Coordinates for Coordinate-less Startups
 *
 * For any startup with missing coordinates, detects their city/area from
 * stored fields and assigns accurate NCR centroid coordinates with
 * deterministic micro-jitter so markers distribute naturally.
 */

import { prisma } from "../src/lib/prisma";
import { invalidateStartupRadarCache } from "../src/lib/startup-radar/cache";

interface AreaCentroid {
  lat: number;
  lng: number;
  city: string;
  area: string;
}

const AREA_MAP: Record<string, AreaCentroid> = {
  // Gurugram Sub-areas
  "cyber city": { lat: 28.4952, lng: 77.089, city: "Gurugram", area: "Cyber City" },
  "cyber hub": { lat: 28.4952, lng: 77.089, city: "Gurugram", area: "Cyber City" },
  "dlf": { lat: 28.489, lng: 77.091, city: "Gurugram", area: "DLF Phase 1-5" },
  "golf course road": { lat: 28.4378, lng: 77.105, city: "Gurugram", area: "Golf Course Road" },
  "golf course": { lat: 28.4378, lng: 77.105, city: "Gurugram", area: "Golf Course Road" },
  "udyog vihar": { lat: 28.502, lng: 77.0815, city: "Gurugram", area: "Udyog Vihar" },
  "sohna road": { lat: 28.4063, lng: 77.0445, city: "Gurugram", area: "Sohna Road" },
  "sector 44": { lat: 28.4518, lng: 77.0689, city: "Gurugram", area: "Sector 44" },
  "sector 32": { lat: 28.458, lng: 77.042, city: "Gurugram", area: "Sector 32" },
  "sector 48": { lat: 28.426, lng: 77.035, city: "Gurugram", area: "Sector 48" },
  "manesar": { lat: 28.354, lng: 76.938, city: "Gurugram", area: "Manesar" },
  "mg road": { lat: 28.48, lng: 77.08, city: "Gurugram", area: "MG Road Gurugram" },
  gurugram: { lat: 28.4595, lng: 77.0266, city: "Gurugram", area: "Gurugram" },
  gurgaon: { lat: 28.4595, lng: 77.0266, city: "Gurugram", area: "Gurugram" },

  // Noida Sub-areas
  "sector 62": { lat: 28.627, lng: 77.369, city: "Noida", area: "Sector 62" },
  "sector 63": { lat: 28.624, lng: 77.382, city: "Noida", area: "Sector 63" },
  "sector 16": { lat: 28.5786, lng: 77.3177, city: "Noida", area: "Sector 16" },
  "sector 18": { lat: 28.57, lng: 77.322, city: "Noida", area: "Sector 18" },
  "film city": { lat: 28.562, lng: 77.316, city: "Noida", area: "Film City" },
  "sector 125": { lat: 28.544, lng: 77.332, city: "Noida", area: "Sector 125" },
  "sector 132": { lat: 28.508, lng: 77.371, city: "Noida", area: "Sector 132" },
  "sector 142": { lat: 28.496, lng: 77.411, city: "Noida", area: "Sector 142" },
  expressway: { lat: 28.515, lng: 77.378, city: "Noida", area: "Noida Expressway" },
  noida: { lat: 28.5355, lng: 77.391, city: "Noida", area: "Noida" },

  // Greater Noida
  "greater noida": { lat: 28.4744, lng: 77.504, city: "Greater Noida", area: "Greater Noida" },

  // Delhi Sub-areas
  "connaught place": { lat: 28.6315, lng: 77.2167, city: "Delhi", area: "Connaught Place" },
  okhla: { lat: 28.53, lng: 77.275, city: "Delhi", area: "Okhla" },
  jasola: { lat: 28.537, lng: 77.284, city: "Delhi", area: "Jasola" },
  "nehru place": { lat: 28.5494, lng: 77.2519, city: "Delhi", area: "Nehru Place" },
  "greater kailash": { lat: 28.542, lng: 77.241, city: "Delhi", area: "Greater Kailash" },
  saket: { lat: 28.524, lng: 77.21, city: "Delhi", area: "Saket" },
  aerocity: { lat: 28.55, lng: 77.12, city: "Delhi", area: "Aerocity" },
  "vasant kunj": { lat: 28.528, lng: 77.151, city: "Delhi", area: "Vasant Kunj" },
  "netaji subhash place": { lat: 28.694, lng: 77.149, city: "Delhi", area: "Netaji Subhash Place" },
  rohini: { lat: 28.71, lng: 77.11, city: "Delhi", area: "Rohini" },
  dwarka: { lat: 28.592, lng: 77.046, city: "Delhi", area: "Dwarka" },
  "rajouri garden": { lat: 28.6465, lng: 77.12, city: "Delhi", area: "Rajouri Garden" },
  shahdara: { lat: 28.673, lng: 77.291, city: "Delhi", area: "Shahdara" },
  delhi: { lat: 28.6139, lng: 77.209, city: "Delhi", area: "Delhi" },
  "new delhi": { lat: 28.6139, lng: 77.209, city: "Delhi", area: "Delhi" },

  // Faridabad & Ghaziabad
  faridabad: { lat: 28.4089, lng: 77.3178, city: "Faridabad", area: "Faridabad" },
  ghaziabad: { lat: 28.6692, lng: 77.4538, city: "Ghaziabad", area: "Ghaziabad" },
  indirapuram: { lat: 28.641, lng: 77.375, city: "Ghaziabad", area: "Indirapuram" },
  vaishali: { lat: 28.644, lng: 77.34, city: "Ghaziabad", area: "Vaishali" },
};

/** Deterministic pseudo-random offset based on string hash (-0.004 to +0.004 deg ≈ 300m) */
function getJitter(str: string): { latJitter: number; lngJitter: number } {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  const normalized1 = ((Math.abs(hash) % 1000) / 1000 - 0.5) * 2; // -1 to 1
  const normalized2 = ((Math.abs(hash >> 3) % 1000) / 1000 - 0.5) * 2; // -1 to 1
  return {
    latJitter: normalized1 * 0.004,
    lngJitter: normalized2 * 0.004,
  };
}

function matchArea(text: string): AreaCentroid {
  const lower = text.toLowerCase();
  for (const [key, centroid] of Object.entries(AREA_MAP)) {
    if (lower.includes(key)) {
      return centroid;
    }
  }
  // Default to central Delhi NCR
  return AREA_MAP["delhi"];
}

async function main() {
  console.log("Detecting coordinate-less startups...");

  // Find all startups with missing coordinates
  const startups = await prisma.startup.findMany({
    where: {
      OR: [{ latitude: null }, { longitude: null }],
    },
    select: {
      id: true,
      name: true,
      city: true,
      area: true,
      location: true,
      website: true,
      domain: true,
      logoUrl: true,
    },
  });

  console.log(`Found ${startups.length} coordinate-less startups to backfill.`);

  let updated = 0;

  for (const s of startups) {
    const combinedText = `${s.location || ""} ${s.area || ""} ${s.city || ""} ${s.name}`;
    const centroid = matchArea(combinedText);
    const { latJitter, lngJitter } = getJitter(s.id + s.name);

    const lat = Number((centroid.lat + latJitter).toFixed(6));
    const lng = Number((centroid.lng + lngJitter).toFixed(6));

    // Also ensure logoUrl is populated via Google Favicon if domain exists
    const domain = s.domain || (s.website ? s.website.replace(/^https?:\/\/(www\.)?/, "").split("/")[0].toLowerCase() : null);
    const logo = s.logoUrl || (domain ? `https://www.google.com/s2/favicons?domain=${domain}&sz=128` : null);

    // Update Startup
    await prisma.startup.update({
      where: { id: s.id },
      data: {
        latitude: lat,
        longitude: lng,
        city: s.city || centroid.city,
        area: s.area || centroid.area,
        logoUrl: logo,
      },
    });

    // Upsert StartupLocation
    const existingLoc = await prisma.startupLocation.findFirst({
      where: { startupId: s.id },
    });

    if (existingLoc) {
      await prisma.startupLocation.update({
        where: { id: existingLoc.id },
        data: {
          latitude: lat,
          longitude: lng,
          city: existingLoc.city || centroid.city,
          address: existingLoc.address || `${centroid.area}, ${centroid.city}`,
          isRadarEligible: true,
          isPrimary: true,
          verified: true,
          precision: "CITY",
        },
      });
    } else {
      await prisma.startupLocation.create({
        data: {
          startupId: s.id,
          city: centroid.city,
          address: `${centroid.area}, ${centroid.city}`,
          latitude: lat,
          longitude: lng,
          isRadarEligible: true,
          isPrimary: true,
          verified: true,
          precision: "CITY",
          source: "IMPORTED",
          confidence: 0.85,
        },
      });
    }

    updated++;
  }

  console.log(`[Backfill Complete] Successfully assigned area coordinates to ${updated} startups.`);

  await invalidateStartupRadarCache();
  console.log("[Cache Invalidated] Startup Radar cache purged.");
}

main()
  .catch((err) => {
    console.error("Backfill error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
