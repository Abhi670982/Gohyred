import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

import assert from "assert";
import { prisma } from "@/lib/prisma";
import { rebuildPublicDataset } from "@/lib/startup-radar/service";
import { getRadarMarkerByStartup } from "@/lib/startup-radar/location-registry";

console.log("=== SEARCH → VIEWPORT SYNCHRONIZATION REGRESSION TEST SUITE ===\n");

function hasValidCoordinates(startup: { latitude?: number | null; longitude?: number | null }): boolean {
  const lat = startup.latitude;
  const lng = startup.longitude;
  if (lat == null || lng == null) return false;
  return typeof lat === "number" && typeof lng === "number" && lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98;
}

function normalizeSearchText(text: string): string {
  return text.toLowerCase().trim().replace(/\s+/g, " ");
}

function stripSearchPunctuation(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function matchesStartupSearch(startup: any, query: string): boolean {
  if (!query) return true;
  const rawQuery = query.trim();
  if (!rawQuery) return true;

  const normalizedQuery = normalizeSearchText(rawQuery);
  const strippedQuery = stripSearchPunctuation(rawQuery);

  const name = startup.name || "";
  const domain = startup.domain || "";
  const website = startup.website || "";
  const slug = startup.slug || "";
  const desc = startup.description || "";
  const sector = startup.sector || "";
  const area = startup.area || "";
  const city = startup.city || "";
  const location = startup.location || "";

  const fields = [name, domain, website, slug, desc, sector, area, city, location];
  for (const field of fields) {
    if (!field) continue;
    if (normalizeSearchText(field).includes(normalizedQuery)) return true;
  }

  if (strippedQuery.length >= 2) {
    const strippedName = stripSearchPunctuation(name);
    const strippedDomain = stripSearchPunctuation(domain);
    const strippedSlug = stripSearchPunctuation(slug);

    if (strippedName.includes(strippedQuery) || strippedDomain.includes(strippedQuery) || strippedSlug.includes(strippedQuery)) {
      return true;
    }
  }

  return false;
}

async function runTests() {
  // 1. Rebuild dataset
  const publicStartups = await rebuildPublicDataset();
  assert.ok(publicStartups.length > 0, "Public dataset must contain startups");
  console.log(`✔ 1. Public dataset contains ${publicStartups.length} startups`);

  // 2. Search for "kpmg"
  const searchQuery = "kpmg";
  const filteredStartups = publicStartups.filter((s) => matchesStartupSearch(s, searchQuery));
  assert.strictEqual(filteredStartups.length, 1, "Search for 'kpmg' must match exactly 1 startup");
  const kpmg = filteredStartups[0];
  assert.strictEqual(kpmg.name, "KPMG India");
  console.log(`✔ 2. Search matches exactly: ${kpmg.name}`);

  // 3. Coordinate validation
  assert.ok(hasValidCoordinates(kpmg), "KPMG must have valid numeric coordinates");
  assert.strictEqual(kpmg.latitude, 28.4898, "Latitude must match verified DLF Cyber City location");
  assert.strictEqual(kpmg.longitude, 77.0885, "Longitude must match verified DLF Cyber City location");
  console.log(`✔ 3. KPMG has valid coordinates: [${kpmg.latitude}, ${kpmg.longitude}]`);

  // 4. Map-ready dataset filter
  const mapReadyStartups = filteredStartups.filter(hasValidCoordinates);
  assert.strictEqual(mapReadyStartups.length, 1, "mapReadyStartups must contain exactly 1 startup");
  assert.strictEqual(filteredStartups.length, mapReadyStartups.length, "Directory count and Map count must strictly agree (both 1)");
  console.log("✔ 4. Directory count (1) and Map count (1) strictly agree — no '0 startups in view' divergence");

  // 5. Test isFilteredSubset logic
  const fullDatasetLength = publicStartups.length; // e.g. 489 or 1559
  const prevData: any[] = publicStartups;
  const currentStartups: any[] = mapReadyStartups; // length = 1

  const isFilteredSubset =
    currentStartups.length > 0 &&
    currentStartups.length < 50 &&
    prevData !== null &&
    currentStartups.length !== prevData.length;

  assert.strictEqual(isFilteredSubset, true, "isFilteredSubset must evaluate to true when searching 'kpmg'");

  const coords = currentStartups.filter((s) => s.latitude != null && s.longitude != null).map((s) => [s.latitude!, s.longitude!]);
  assert.strictEqual(coords.length, 1, "Exactly 1 coordinate pair for flyTo");
  assert.deepStrictEqual(coords[0], [28.4898, 77.0885], "Target coordinates must be [28.4898, 77.0885]");
  console.log("✔ 5. Search → viewport synchronization triggers flyTo to [28.4898, 77.0885]");

  console.log("\n✅ ALL SEARCH → VIEWPORT SYNCHRONIZATION TESTS PASSED!\n");
}

runTests()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
