/**
 * Positive-Path Test for Startup Radar Location Enrichment
 * 
 * Creates a temporary test startup with a known official website that has
 * a verified NCR street address, runs the enrichment pipeline on it,
 * verifies all stages, then cleans up.
 * 
 * SAFETY: Uses isolated test data, does not touch production startups.
 */
import 'dotenv/config';
import { prisma } from '../src/lib/prisma';
import { enrichLocationForCompany } from '../src/lib/startup-radar/location-enrichment';
import { isWithinDelhiNcr } from '../src/lib/startup-radar/location-registry';
import { isIndiaCountry, isRadarEligiblePrecision, classifyLocationPrecision, canonicalNcrCity, buildFullAddress } from '../src/lib/startup-radar/address';
import { geocodeAddress } from '../src/lib/startup-radar/geocoder';
import { geocodeHitMatchesAddress } from '../src/lib/startup-radar/address';

const TEST_PREFIX = '__positive_path_test__';

interface TestFixture {
  name: string;
  slug: string;
  website: string;
  city: string;
  description: string;
}

// Real companies with known NCR offices and JSON-LD / contact pages
const FIXTURES: TestFixture[] = [
  {
    name: 'Policybazaar Test Fixture',
    slug: TEST_PREFIX + 'policybazaar',
    website: 'https://policybazaar.com',
    city: 'Gurugram',
    description: 'Known NCR HQ — Sector 44, Gurugram (JSON-LD on site)',
  },
  {
    name: 'Zomato Test Fixture',
    slug: TEST_PREFIX + 'zomato',
    website: 'https://zomato.com',
    city: 'Gurugram',
    description: 'Known NCR HQ — Ground Floor, 12A, Sector 48, Gurugram',
  },
  {
    name: 'Paytm Test Fixture',
    slug: TEST_PREFIX + 'paytm',
    website: 'https://paytm.com',
    city: 'Noida',
    description: 'Known NCR HQ — Noida, UP',
  },
];

async function cleanup() {
  console.log('\n--- CLEANUP ---');
  const testStartups = await prisma.startup.findMany({
    where: { slug: { startsWith: TEST_PREFIX } },
    select: { id: true, slug: true },
  });
  for (const s of testStartups) {
    await prisma.startupLocation.deleteMany({ where: { startupId: s.id } });
    await prisma.startupLocationEnrichment.deleteMany({ where: { startupId: s.id } });
    await prisma.startup.delete({ where: { id: s.id } });
    console.log('  Cleaned up: ' + s.slug);
  }
}

async function main() {
  console.log('===============================================');
  console.log('  POSITIVE-PATH TEST — Startup Radar Enrichment');
  console.log('===============================================');
  console.log('  Fixtures: ' + FIXTURES.length);
  console.log('  Concurrency: 1 (sequential)');
  console.log('  Mode: WRITE (isolated test data)');
  console.log('-----------------------------------------------\n');

  // Pre-cleanup any leftover test data
  await cleanup();

  // Phase 0: Verify prerequisites
  console.log('\n=== PHASE 0: PREREQUISITES ===');
  console.log('  isIndiaCountry("IN"): ' + isIndiaCountry('IN'));
  console.log('  isIndiaCountry("India"): ' + isIndiaCountry('India'));
  console.log('  canonicalNcrCity("Gurugram"): ' + canonicalNcrCity('Gurugram'));
  console.log('  canonicalNcrCity("Noida"): ' + canonicalNcrCity('Noida'));
  console.log('  isRadarEligiblePrecision("EXACT_ADDRESS"): ' + isRadarEligiblePrecision('EXACT_ADDRESS'));
  console.log('  isRadarEligiblePrecision("BUILDING_OFFICE"): ' + isRadarEligiblePrecision('BUILDING_OFFICE'));
  console.log('  isRadarEligiblePrecision("CITY"): ' + isRadarEligiblePrecision('CITY'));
  console.log('  isWithinDelhiNcr(28.46, 77.03): ' + isWithinDelhiNcr(28.46, 77.03) + ' (Gurugram center)');
  console.log('  isWithinDelhiNcr(28.57, 77.35): ' + isWithinDelhiNcr(28.57, 77.35) + ' (Noida center)');
  console.log('  isWithinDelhiNcr(12.97, 77.59): ' + isWithinDelhiNcr(12.97, 77.59) + ' (Bangalore = false)');

  // Phase 0.5: Test geocoder with a known address
  console.log('\n=== PHASE 0.5: GEOCODER SMOKE TEST ===');
  const testAddress = 'Sector 44, Gurugram, Haryana 122003, India';
  console.log('  Testing geocoder with: "' + testAddress + '"');
  const geoResult = await geocodeAddress(testAddress);
  if (geoResult) {
    console.log('  Geocoder returned: lat=' + geoResult.latitude + ', lng=' + geoResult.longitude);
    console.log('  Display: ' + geoResult.displayName);
    console.log('  Category: ' + geoResult.category);
    const matchesAddr = geocodeHitMatchesAddress(geoResult.displayName, testAddress);
    console.log('  Hit matches address: ' + matchesAddr);
    const inNcr = isWithinDelhiNcr(geoResult.latitude, geoResult.longitude);
    console.log('  Within Delhi NCR: ' + inNcr);
  } else {
    console.log('  *** GEOCODER RETURNED NULL — cannot proceed with positive path ***');
    console.log('  This may indicate Nominatim is down or the address is not indexed.');
  }

  // Phase 1: Create test startups
  console.log('\n=== PHASE 1: CREATE TEST FIXTURES ===');
  const createdIds: string[] = [];
  for (const f of FIXTURES) {
    const startup = await prisma.startup.create({
      data: {
        name: f.name,
        slug: f.slug,
        website: f.website,
        city: f.city,
        dataSource: 'manual',
        verified: false,
      },
    });
    // Create enrichment row in PENDING state
    await prisma.startupLocationEnrichment.create({
      data: {
        id: 'enrichment-' + startup.id,
        startupId: startup.id,
        status: 'PENDING',
      },
    });
    createdIds.push(startup.id);
    console.log('  Created: ' + f.name + ' (id: ' + startup.id + ')');
    console.log('    website: ' + f.website + ' | city: ' + f.city);
  }

  // Phase 2: Run enrichment on each (concurrency=1, sequential)
  console.log('\n=== PHASE 2: RUN ENRICHMENT ===');
  const startTime = Date.now();
  const results: any[] = [];

  for (const id of createdIds) {
    const startup = await prisma.startup.findUnique({
      where: { id },
      select: { id: true, name: true, city: true, website: true, domain: true },
    });
    if (!startup) continue;

    console.log('\n  --- Processing: ' + startup.name + ' ---');
    console.log('  website (knownWebsite): ' + startup.website);
    
    const result = await enrichLocationForCompany({
      startupId: startup.id,
      name: startup.name,
      city: startup.city,
      website: startup.website || startup.domain,
      careerSiteUrls: [],
    });

    console.log('  Result: ' + result.status);
    console.log('  Website found: ' + result.website);
    console.log('  Locations found: ' + result.locationsFound);
    console.log('  Radar eligible: ' + result.radarEligible);
    results.push({ name: startup.name, ...result });
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

  // Phase 3: Verify database state
  console.log('\n=== PHASE 3: DATABASE VERIFICATION ===');

  for (const id of createdIds) {
    const enrichment = await prisma.startupLocationEnrichment.findUnique({
      where: { startupId: id },
      include: { startup: { select: { name: true } } },
    });
    if (!enrichment) continue;
    console.log('\n  ' + enrichment.startup.name + ':');
    console.log('    status: ' + enrichment.status);
    console.log('    attempts: ' + enrichment.attempts);
    console.log('    website: ' + enrichment.website);
    console.log('    locationsFound: ' + enrichment.locationsFound);
    console.log('    locationsRadarEligible: ' + enrichment.locationsRadarEligible);
    console.log('    lastError: ' + enrichment.lastError);

    const locs = await prisma.startupLocation.findMany({
      where: { startupId: id },
    });
    for (const loc of locs) {
      console.log('    Location:');
      console.log('      address: ' + loc.address);
      console.log('      city: ' + loc.city);
      console.log('      country: ' + loc.country);
      console.log('      precision: ' + loc.precision);
      console.log('      lat: ' + loc.latitude + ' | lng: ' + loc.longitude);
      console.log('      isRadarEligible: ' + loc.isRadarEligible);
      console.log('      source: ' + loc.source);
      console.log('      sourceUrl: ' + loc.sourceUrl);
      console.log('      geocodeError: ' + loc.geocodeError);
      console.log('      verified: ' + loc.verified);
      console.log('      isPrimary: ' + loc.isPrimary);
    }
  }

  // Phase 4: Summary
  console.log('\n===============================================');
  console.log('  POSITIVE-PATH TEST SUMMARY');
  console.log('===============================================');
  console.log('  Duration: ' + elapsed + 's');
  console.log('  Companies tested: ' + FIXTURES.length);
  const succeeded = results.filter(r => r.status === 'success').length;
  const failed = results.filter(r => r.status === 'failed').length;
  const withLocations = results.filter(r => r.locationsFound > 0).length;
  const withEligible = results.filter(r => r.radarEligible > 0).length;
  console.log('  Succeeded: ' + succeeded);
  console.log('  Failed: ' + failed);
  console.log('  With locations: ' + withLocations);
  console.log('  Radar eligible: ' + withEligible);

  for (const r of results) {
    console.log('  ' + r.name + ': ' + r.status + ' | locs: ' + r.locationsFound + ' | eligible: ' + r.radarEligible + ' | website: ' + r.website);
  }

  // Phase 5: Cleanup test data
  await cleanup();
  console.log('\n  Test data cleaned up. No production data was modified.');
}

main()
  .catch((err) => {
    console.error('[FATAL]:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    try {
      const { getRedisClient } = await import('../src/lib/redis');
      const redis = getRedisClient();
      if (redis) redis.disconnect();
    } catch {}
  });
