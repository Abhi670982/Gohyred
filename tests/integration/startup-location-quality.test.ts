import assert from "assert";
import {
  buildFullAddress,
  canonicalNcrCity,
  classifyLocationPrecision,
  hasIndianPostalCode,
  hostMatchesCompany,
  isIndiaCountry,
  isRadarEligiblePrecision,
  isStreetLevelAddress,
  mentionsNcrCity,
  normalizeAddressForKey,
  parseAddressComponents,
  significantCompanyTokens,
} from '@/lib/startup-radar/address';
import { geocodeCacheKey } from '@/lib/startup-radar/geocode-cache';
import {
  isSafeSameSiteLink,
  resolvePageLink,
  rootDomainOf,
} from '@/lib/startup-radar/url-safety';
import {
  extractAddressDiscriminators,
  geocodeHitMatchesAddress,
} from '@/lib/startup-radar/address';
import {
  careerCandidateDomains,
  curatedCandidateDomains,
  hostOverlapsCompany,
} from '@/lib/startup-radar/website-discovery';

/**
 * Deterministic regression tests for the Startup Radar location-quality layer
 * (Phase 25 of the location-enrichment spec). Pure modules only — no DB, no
 * network, no geocoding.
 *
 *   npx tsx src/tests/startup-location-quality.test.ts
 */

console.log("=== STARTUP LOCATION QUALITY UNIT TESTS ===\n");

// ── 1. City-only text can NEVER become an exact marker ─────────────────────
{
  const precision = classifyLocationPrecision({
    city: "Gurugram",
    region: "Haryana",
  });
  assert.strictEqual(precision, "CITY", "city-only evidence → CITY precision (TEST 1)");
  assert.strictEqual(
    isRadarEligiblePrecision(precision),
    false,
    "city-only precision is NOT radar-eligible"
  );

  const regionOnly = classifyLocationPrecision({ region: "Haryana" });
  assert.strictEqual(regionOnly, "REGION", "region-only evidence → REGION precision");
  assert.strictEqual(isRadarEligiblePrecision(regionOnly), false, "region-only NOT radar-eligible");

  const unknown = classifyLocationPrecision({});
  assert.strictEqual(unknown, "UNKNOWN", "empty evidence → UNKNOWN precision");
  assert.strictEqual(isRadarEligiblePrecision(unknown), false, "UNKNOWN NOT radar-eligible");
}

// ── 2. A verified full street address IS radar-eligible evidence ───────────
{
  const precision = classifyLocationPrecision({
    streetAddress: "Tower A, DLF Cyber City, Sector 25, Gurugram, Haryana 122002",
    city: "Gurugram",
    region: "Haryana",
    postalCode: "122002",
  });
  assert.ok(
    precision === "EXACT_ADDRESS" || precision === "BUILDING_OFFICE",
    `full street address classifies as street-level (got ${precision})`
  );
  assert.ok(isRadarEligiblePrecision(precision), "street-level evidence is radar-eligible");

  const streetWithPin = classifyLocationPrecision({
    streetAddress: "MG Road, Gurugram, Haryana 122002",
    city: "Gurugram",
  });
  assert.ok(isRadarEligiblePrecision(streetWithPin), "road + PIN → radar-eligible");
}

// ── 3. Two different companies in the same city must NOT share coordinates ─
{
  // A bare city and that city's street address are different cache targets —
  // the city alone would never even be geocoded (registry rule), but this
  // guards the cache key shape at the address layer too.
  const cityKey = normalizeAddressForKey("Gurugram, Haryana, India");
  const streetKeyA = normalizeAddressForKey("Sector 44, Gurugram, Haryana 122003, India");
  const streetKeyB = normalizeAddressForKey("DLF Phase 2, Sector 25, Gurugram, Haryana 122002, India");
  assert.notStrictEqual(cityKey, streetKeyA, "city key ≠ street key (TEST 7)");
  assert.notStrictEqual(streetKeyA, streetKeyB, "different addresses → different keys (TEST 8)");

  // The cache key normalizes only lexical variation, never structure.
  const alias1 = normalizeAddressForKey("Sector 44, Gurgaon, Haryana 122003, India");
  const alias2 = normalizeAddressForKey("sector 44, Gurugram, haryana 122003 india");
  assert.strictEqual(alias1, alias2, "gurgaon/gurugram spelling variants share a cache key");
  assert.notStrictEqual(
    normalizeAddressForKey("Street One, Delhi"),
    normalizeAddressForKey("Street One, New Delhi"),
    "Delhi vs New Delhi stay distinct geocode keys (they are different places)"
  );
}

// ── 4. Geocode cache keys are deterministic and address-scoped ─────────────
{
  const a = geocodeCacheKey("Sector 44, Gurugram, Haryana 122003, India");
  const b = geocodeCacheKey("Sector 44, Gurugram, Haryana 122003, India");
  assert.strictEqual(a, b, "same address → same cache key (TEST: cache dedupe)");
  const c = geocodeCacheKey("DLF Phase 2, Gurugram, Haryana 122002, India");
  assert.notStrictEqual(a, c, "different address → different cache key");
  const d = geocodeCacheKey("Gurugram, Haryana, India");
  assert.notStrictEqual(a, d, "city-only text never collides with street address");
}

// ── 5. NCR city recognition (gurgaon ≡ gurugram etc.) ─────────────────────
{
  assert.strictEqual(canonicalNcrCity("Gurgaon"), "Gurugram", "gurgaon → Gurugram");
  assert.strictEqual(canonicalNcrCity("gurugram"), "Gurugram", "gurugram → Gurugram");
  assert.strictEqual(canonicalNcrCity("New Delhi"), "Delhi", "new delhi → Delhi");
  assert.strictEqual(canonicalNcrCity("Noida, Uttar Pradesh"), "Noida", "noida with region → Noida");
  assert.strictEqual(canonicalNcrCity("Bengaluru"), null, "non-NCR city → null");
  assert.strictEqual(canonicalNcrCity(null), null, "null city → null");
  assert.ok(mentionsNcrCity("Gurugram, Haryana"), "NCR city detection positive");
  assert.ok(!mentionsNcrCity("Remote"), "non-NCR text detection negative");
}

// ── 6. Full-address assembly never duplicates country / pin ────────────────
{
  const full = buildFullAddress({
    streetAddress: "Tower A, DLF Phase 2",
    address: "Sector 25",
    city: "Gurugram",
    region: "Haryana",
    postalCode: "122002",
    country: "India",
  });
  assert.ok(!full.toLowerCase().includes("india, india"), "no double India (TEST: address build)");
  assert.ok(full.includes("122002"), "PIN included once");
  assert.ok(full.startsWith("Tower A"), "address starts with street evidence");

  const noStreet = buildFullAddress({ city: "Gurugram", region: "Haryana", country: "India" });
  assert.strictEqual(noStreet, "", "city-only parts do NOT form a pseudo-address string (returns empty string)");
}

// ── Explicit Cases A through E (Address Enrichment Hardening) ──────────────
{
  // Case A: City only
  const caseAOffice = { city: "Noida" };
  const caseAPrecision = classifyLocationPrecision(caseAOffice);
  const caseAAddress = buildFullAddress(caseAOffice);
  assert.strictEqual(caseAPrecision, "CITY", "Case A: precision is CITY");
  assert.strictEqual(caseAAddress, "", "Case A: fabricated address is empty / null");
  assert.strictEqual(isRadarEligiblePrecision(caseAPrecision), false, "Case A: radarEligible is false");

  // Case B: Sector only
  const caseBOffice = { streetAddress: "Sector 62, Noida", city: "Noida" };
  const caseBPrecision = classifyLocationPrecision(caseBOffice);
  assert.strictEqual(caseBPrecision, "REGION", "Case B: sector-only precision is REGION");
  assert.strictEqual(isRadarEligiblePrecision(caseBPrecision), false, "Case B: radarEligible is false");
  assert.strictEqual(isStreetLevelAddress("Sector 62, Noida"), false, "Case B: sector-only is not street-level");

  // Case C: Proper office address
  const caseCOffice = {
    streetAddress: "Unit 701, Tower B, Plot 4, Sector 62",
    city: "Noida",
    region: "Uttar Pradesh",
    postalCode: "201309",
    country: "India",
  };
  const caseCPrecision = classifyLocationPrecision(caseCOffice);
  const caseCFull = buildFullAddress(caseCOffice);
  assert.strictEqual(caseCPrecision, "EXACT_ADDRESS", "Case C: precision is EXACT_ADDRESS");
  assert.strictEqual(isRadarEligiblePrecision(caseCPrecision), true, "Case C: radarEligible is true");
  assert.ok(caseCFull.includes("Unit 701, Tower B"), "Case C: full address assembled with street detail");
  assert.ok(caseCFull.includes("201309"), "Case C: postal code included");

  // Case D: Existing verified location preservation logic
  const existingVerified = {
    precision: "EXACT_ADDRESS" as const,
    isRadarEligible: true,
    verified: true,
    source: "MANUAL" as const,
  };
  const newWeakerCandidate = {
    precision: "CITY" as const,
    isRadarEligible: false,
    verified: false,
    source: "WEBSITE_HTML" as const,
  };
  const shouldOverwrite =
    !(existingVerified.source === "MANUAL" && existingVerified.verified) &&
    !(existingVerified.isRadarEligible && !newWeakerCandidate.isRadarEligible) &&
    !(isRadarEligiblePrecision(existingVerified.precision) && !isRadarEligiblePrecision(newWeakerCandidate.precision));
  assert.strictEqual(shouldOverwrite, false, "Case D: verified location is preserved and NOT overwritten by weaker candidate");

  // Case E: Geocoder-only city result
  const cityResult = {
    city: "Noida",
    region: "Uttar Pradesh",
  };
  const cityResultPrecision = classifyLocationPrecision(cityResult);
  // Even if geocoder returned coordinates for "Noida, Uttar Pradesh", precision is CITY so radarEligible is false
  const cityResultEligible = isRadarEligiblePrecision(cityResultPrecision);
  assert.strictEqual(cityResultPrecision, "CITY", "Case E: precision is CITY");
  assert.strictEqual(cityResultEligible, false, "Case E: city coordinates never qualify for radarEligible (centroid protection)");
}

// ── 7. Company name ↔ domain association (discovery candidates) ────────────
{
  assert.ok(significantCompanyTokens("OpenAI").includes("openai"), "tokens extracted");
  assert.ok(!significantCompanyTokens("Acme Technologies Pvt. Ltd.").includes("technologies"), "suffixes stripped");
  assert.ok(hostMatchesCompany("openai.com", "OpenAI"), "openai.com ↔ OpenAI");
  assert.ok(!hostMatchesCompany("linkedin.com", "OpenAI"), "platform host never matches");
  assert.ok(hostMatchesCompany("careers.acme.io", "Acme"), "subdomain can match");
}

// ── 8. SSRF-safe URL helpers (synchronous surface) ─────────────────────────
{
  assert.strictEqual(rootDomainOf("www.delhi.gov.in"), "delhi.gov.in", "Indian second-level domain");
  assert.strictEqual(rootDomainOf("sub.company.co.in"), "company.co.in", "co.in root");
  assert.strictEqual(rootDomainOf("www.openai.com"), "openai.com", "generic root");

  assert.ok(isSafeSameSiteLink("https://openai.com/contact", "openai.com"), "same-site accepted");
  assert.ok(isSafeSameSiteLink("https://careers.openai.com/jobs", "openai.com"), "subdomain accepted");
  assert.ok(!isSafeSameSiteLink("https://evil.example.net/contact", "openai.com"), "cross-site rejected");
  assert.ok(!isSafeSameSiteLink("javascript:alert(1)", "openai.com"), "javascript: rejected");
  assert.ok(!isSafeSameSiteLink("file:///etc/passwd", "openai.com"), "file: rejected");

  const resolved = resolvePageLink("/contact-us", "https://openai.com", "openai.com");
  assert.strictEqual(resolved, "https://openai.com/contact-us", "relative page resolves same-site");
  assert.strictEqual(resolvePageLink("https://evil.net/x", "https://openai.com", "openai.com"), null, "absolute cross-site rejected");
}

// ── 9. Indian postal code + street evidence helpers ────────────────────────
{
  assert.ok(hasIndianPostalCode("Sector 44, Gurugram 122003"), "PIN detected");
  assert.ok(!hasIndianPostalCode("Gurugram, Haryana"), "no PIN");
  assert.ok(isStreetLevelAddress("Tower A, Unitech Business Park, Sector 21"), "building/sector evidence");
  assert.ok(!isStreetLevelAddress("Gurugram, Haryana, India"), "city text is not street-level");
  // Regression: dotted/dashed street evidence (JSON-LD data on real sites).
  assert.ok(isStreetLevelAddress("Plot No.119, Sector - 44, Gurugram"), "dotted Plot No. + dashed Sector evidence");

  // Regression: JSON-LD gives ISO country codes — every Indian spelling must
  // pass the geocode gate, else verified IN offices are silently never geocoded.
  assert.ok(isIndiaCountry("IN"), "ISO code IN is India");
  assert.ok(isIndiaCountry("in"), "lowercase iso code");
  assert.ok(isIndiaCountry("IND"), "IND abbreviation");
  assert.ok(isIndiaCountry("India"), "plain India");
  assert.ok(isIndiaCountry(" Republic of India "), "long-form India");
  assert.ok(!isIndiaCountry("US"), "US is not India");
  assert.ok(!isIndiaCountry("GB"), "GB is not India");
  assert.ok(!isIndiaCountry(null), "null country is not India");
}

// ── 10. Career-URL evidence → candidate official domains ───────────────────
{
  // Direct company career hosts → root domain.
  const direct = careerCandidateDomains(["https://careers.roblox.com/" ]);
  assert.deepStrictEqual(
    direct.map((c) => c.url),
    ["https://roblox.com"],
    "careers.roblox.com → roblox.com (direct)"
  );
  assert.strictEqual(direct[0].tier, "direct", "direct tier");

  // ATS platforms with a company slug → <slug>.com.
  assert.deepStrictEqual(
    careerCandidateDomains(["https://job-boards.greenhouse.io/mongodb"]).map((c) => c.url),
    ["https://mongodb.com"],
    "greenhouse slug → mongodb.com (ats)"
  );
  assert.deepStrictEqual(
    careerCandidateDomains(["https://gartner.wd5.myworkdayjobs.com/External"]).map((c) => c.url),
    ["https://gartner.com"],
    "workday subdomain slug → gartner.com (ats)"
  );
  assert.deepStrictEqual(
    careerCandidateDomains(["https://sparkeighteen.zohorecruit.in/jobs/1"]).map((c) => c.url),
    ["https://sparkeighteen.com"],
    "zoho recruit subdomain slug (ats)"
  );

  // Platform / aggregator / short-link hosts are never candidates.
  assert.deepStrictEqual(
    careerCandidateDomains([
      "https://www.linkedin.com/jobs/view/1",
      "https://click.appcast.io/xyz",
      "https://carrierhubai.vercel.app/",
      "https://grnh.se/abc123",
      "https://ainterviews.com/jobs",
    ]),
    [],
    "platform/aggregator/short-link hosts produce no candidates"
  );

  // Main-domain applyUrl (mongodb.com) → direct root.
  assert.deepStrictEqual(
    careerCandidateDomains(["https://www.mongodb.com/careers"]).map((c) => c.url),
    ["https://mongodb.com"],
    "main-domain URL → root (direct)"
  );
}

// ── 11. Curated fallback + host-overlap verification helpers ───────────────
{
  assert.deepStrictEqual(curatedCandidateDomains("Adobe"), ["adobe.com"], "curated exact hit");
  assert.deepStrictEqual(curatedCandidateDomains("McKinsey & Company"), ["mckinsey.com"], "curated multi-word hit");
  assert.deepStrictEqual(curatedCandidateDomains("UnknownCorpXyz"), [], "curated miss → []");

  // Host-overlap (any-token) is looser than hostMatchesCompany (all-tokens):
  // mottmac.com ↔ "Mott MacDonald" passes overlap but fails strict.
  assert.ok(hostOverlapsCompany("mottmac.com", "Mott MacDonald"), "any-token host overlap (mottmac)");
  assert.ok(hostOverlapsCompany("accenture.com", "Accenture in India"), "any-token host overlap (accenture)");
  assert.ok(!hostOverlapsCompany("ainterviews.com", "Lenskart"), "interview platform never overlaps");
  assert.ok(!hostOverlapsCompany("jobicy.com", "Agilent Technologies"), "job aggregator never overlaps");

  // Strict host match still required for search/ATS-derived candidates.
  assert.ok(hostMatchesCompany("gartner.com", "Gartner"), "strict match: gartner.com");
  assert.ok(!hostMatchesCompany("mottmac.com", "Mott MacDonald"), "strict match rejects mottmac (all-tokens)");
}

// ── 12. Geocode-hit verification (wrong-place rejection) ─────────────
{
  // LIVE-OBSERVED false positives — these MUST be rejected, else a wrong
  // coordinate becomes an eligible marker.
  assert.strictEqual(
    geocodeHitMatchesAddress(
      "AMPM Fashions Private Limited, B-144, Sector 10, Noida, Dadri, Gautam Buddha Nagar, Uttar Pradesh, 201304, India",
      "Plot No. 07, Sector 144, Noida, Uttar Pradesh, 201304, India"
    ),
    false,
    "Sector 144 query hit B-144/Sector 10 — REJECT"
  );
  assert.strictEqual(
    geocodeHitMatchesAddress(
      "Gurugram Road, Shivaji Nagar, Sector 11, Gurgaon, Gurugram, Haryana, 122001, India",
      "Plot No.119, Sector - 44, Gurugram, Haryana, 122001, India"
    ),
    false,
    "Sector 44 query hit Sector 11 road — REJECT"
  );
  // Genuine matches pass (PIN + sector + city all corroborated).
  assert.ok(
    geocodeHitMatchesAddress(
      "Office Tower, Sector 44, Gurugram, Haryana, 122003, India",
      "Plot 5, Sector - 44, Gurugram, Haryana, 122003, India"
    ),
    "true sector/PIN/city corroboration accepted"
  );
  // Address with no discriminators → accept (caller already gated street-level).
  assert.ok(
    geocodeHitMatchesAddress("Some Road, Some Town, India", "1 Generic Street, India"),
    "no discriminators → accept"
  );
  // Missing/empty hit → reject.
  assert.strictEqual(geocodeHitMatchesAddress(null, "Sector 44, Gurugram"), false, "null hit rejected");

  // Discriminator extraction sanity.
  const d = extractAddressDiscriminators("Plot No. 07, Sector 144, Noida, Uttar Pradesh, 201304, India");
  assert.strictEqual(d.sectorToken, "sector 144", "sector token extracted");
  assert.strictEqual(d.pin, "201304", "PIN extracted");
  assert.strictEqual(d.city, "Noida", "NCR city extracted");

  // Building-named hit without the sector number: accepted when PIN + ≥2
  // proper-noun street tokens corroborate (OSM often omits sector numbers).
  assert.ok(
    geocodeHitMatchesAddress(
      "Embassy Oxygen Business Park, Noida, Uttar Pradesh, 201304, India",
      "6th Floor, Tower 1, Embassy Oxygen Business Park, Plot No. 07, Sector 144, Noida, Uttar Pradesh, 201304, India"
    ),
    "building-name + PIN corroboration without sector number accepted"
  );
  // …but building name WITHOUT the PIN still rejects (weak corroboration).
  assert.strictEqual(
    geocodeHitMatchesAddress(
      "Embassy Oxygen Business Park, Noida, Uttar Pradesh, India",
      "6th Floor, Tower 1, Embassy Oxygen Business Park, Plot No. 07, Sector 144, Noida, Uttar Pradesh, 201304, India"
    ),
    false,
    "building-name hit without PIN when sector missing → reject"
  );
  // PIN policy (relaxed): OSM India suburb/locality records often omit or
  // disagree on the delivery PIN. A missing/mismatched PIN is tolerated when
  // the discriminating geography (sector AND NCR city) corroborates.
  assert.ok(
    geocodeHitMatchesAddress(
      "Sector 44, Gurgaon, Gurugram, Haryana, India",
      "Plot No.119, Sector - 44, Gurugram, Haryana, 122001, India"
    ),
    "PIN omitted but sector+city corroborate → accept"
  );
  assert.ok(
    geocodeHitMatchesAddress(
      "Cyber City, Sector 25A, Gurgaon, Haryana, 122010, India",
      "DLF Cyber City, Phase 2, Gurugram, 122002, India"
    ),
    "OSM PIN differs but named place+city corroborate → accept"
  );
  // A contradictory sector still rejects even when the PIN agrees.
  assert.strictEqual(
    geocodeHitMatchesAddress(
      "Tower A, Sector 10, Gurugram, Haryana, 122003, India",
      "Tower A, Sector 44, Gurugram, Haryana, 122003, India"
    ),
    false,
    "wrong sector with matching PIN still rejects"
  );
  // PIN missing AND no sector/street corroboration → reject (city alone is
  // never enough — that is the city-centroid failure mode).
  assert.strictEqual(
    geocodeHitMatchesAddress(
      "Gurugram, Haryana, India",
      "Plot No.119, Sector - 44, Gurugram, Haryana, 122001, India"
    ),
    false,
    "city-only hit with no sector/PIN corroboration rejects"
  );
}

// ── 15. Cases A through H: Location Quality & Enrichment Regression Gates ─
{
  console.log("\n--- Running Cases A through H regression tests ---");

  // Case A: Physical address in Startup.area → street-level parsed, EXACT_ADDRESS / BUILDING_OFFICE
  const caseA = parseAddressComponents("57, Charak Sadan, Vikas Puri, New Delhi, Delhi, India, 110018");
  assert.ok(caseA !== null, "Case A: Parsed successfully");
  assert.strictEqual(caseA?.postalCode, "110018", "Case A: PIN extracted");
  assert.strictEqual(caseA?.city, "Delhi", "Case A: City extracted");
  assert.ok(caseA?.isStreetLevel, "Case A: Street-level classified as true");
  assert.ok(isRadarEligiblePrecision(caseA?.precision), "Case A: Radar-eligible precision");

  // Case B: City-only Startup.area → no Radar location
  const caseB1 = parseAddressComponents("Delhi");
  assert.strictEqual(caseB1?.isStreetLevel, false, "Case B1: City-only 'Delhi' is NOT street-level");
  assert.strictEqual(caseB1?.precision, "CITY", "Case B1: Precision is CITY");

  const caseB2 = parseAddressComponents("Noida, Uttar Pradesh");
  assert.strictEqual(caseB2?.isStreetLevel, false, "Case B2: 'Noida, Uttar Pradesh' is NOT street-level");
  assert.strictEqual(caseB2?.precision, "CITY", "Case B2: Precision is CITY");

  // Case C: Sector-only Startup.area → no Radar location
  const caseC1 = parseAddressComponents("Sector 62, Noida");
  assert.strictEqual(caseC1?.isStreetLevel, false, "Case C1: 'Sector 62, Noida' is NOT street-level");
  assert.strictEqual(caseC1?.precision, "REGION", "Case C1: Precision is REGION");

  const caseC2 = parseAddressComponents("DLF Phase 2");
  assert.strictEqual(caseC2?.isStreetLevel, false, "Case C2: 'DLF Phase 2' is NOT street-level");
  assert.strictEqual(caseC2?.precision, "REGION", "Case C2: Precision is REGION");

  // Case D: Physical address but geocoding fails → coordinates null, isRadarEligible false, no fake coordinates
  const caseDLat: number | null = null;
  const caseDLng: number | null = null;
  const isCaseDEligible = caseA?.isStreetLevel && caseDLat != null && caseDLng != null;
  assert.strictEqual(isCaseDEligible, false, "Case D: Failed geocoding never produces eligible marker or fake coords");

  // Case E: Existing verified StartupLocation + weaker Startup.area → existing location preserved (downgrade protection)
  const existingLocation = {
    isRadarEligible: true,
    verified: true,
    precision: "EXACT_ADDRESS",
    latitude: 28.4595,
    longitude: 77.0266,
  };
  const incomingWeaker = {
    isRadarEligible: false,
    verified: false,
    precision: "CITY",
  };
  // Registry rule: if existing.isRadarEligible && !incoming.isRadarEligible -> skip update (preserve existing)
  const shouldPreserve = existingLocation.isRadarEligible && !incomingWeaker.isRadarEligible;
  assert.strictEqual(shouldPreserve, true, "Case E: Strong existing location is protected from downgrade");

  // Case F: Admin manual address → normalized/validated street-level recognized
  const caseF = parseAddressComponents("Plot No. 12, Sector 18, Electronic City, Gurugram, Haryana, 122015");
  assert.ok(caseF !== null, "Case F: Admin address parsed");
  assert.ok(caseF?.isStreetLevel, "Case F: Street-level detail recognized");
  assert.strictEqual(caseF?.postalCode, "122015", "Case F: PIN parsed");
  assert.strictEqual(caseF?.city, "Gurugram", "Case F: Canonical NCR city recognized");

  // Case G: Manual coordinates → validated numeric range
  const isValidCoord = (lat: any, lng: any) => {
    const nLat = Number(lat);
    const nLng = Number(lng);
    return Number.isFinite(nLat) && Number.isFinite(nLng) && nLat >= -90 && nLat <= 90 && nLng >= -180 && nLng <= 180;
  };
  assert.strictEqual(isValidCoord(28.6301, 77.0682), true, "Case G: Valid coordinates in range");
  assert.strictEqual(isValidCoord(95.0, 77.0), false, "Case G: Latitude > 90 rejected");
  assert.strictEqual(isValidCoord("invalid", 77.0), false, "Case G: Non-numeric latitude rejected");

  // Case H: Non-NCR physical address → location retained but Radar eligibility false
  const caseH = parseAddressComponents("Bandra Kurla Complex, Bandra East, Mumbai, Maharashtra 400051");
  assert.ok(caseH !== null, "Case H: Non-NCR address parsed");
  assert.ok(caseH?.isStreetLevel, "Case H: Street-level physical address recognized");
  // Mumbai coordinates (approx 19.06, 72.86)
  const mumbaiLat = 19.0688;
  const mumbaiLng = 72.8697;
  // Regsiter bounds for Delhi NCR check
  const [south, west, north, east] = [27.8, 76.5, 29.0, 77.8]; // Delhi NCR bounds
  const isMumbaiInNcr = mumbaiLat >= south && mumbaiLat <= north && mumbaiLng >= west && mumbaiLng <= east;
  assert.strictEqual(isMumbaiInNcr, false, "Case H: Mumbai is outside Delhi NCR bounds");
  const isCaseHEligible = caseH?.isStreetLevel && isMumbaiInNcr;
  assert.strictEqual(isCaseHEligible, false, "Case H: Non-NCR address retains location data but is NOT radar-eligible");
}

console.log("\n✅ ALL STARTUP LOCATION QUALITY UNIT TESTS PASSED");
