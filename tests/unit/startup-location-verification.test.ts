import assert from "assert";
import {
  deriveLocationStatus,
  isUsableAddress,
  isUsableCoordinate,
  canOverwriteLocation,
  canonicalizeLocationSource,
  LOCATION_SOURCE_PRIORITY,
} from "@/lib/startup-radar/location-status";
import {
  isValidCoordinatePair,
  STARTUP_RADAR_CATEGORIES,
} from "@/lib/startup-radar/classification";
import { validateManualPin } from "@/lib/startup-radar/admin-location-validation";
import {
  isJobInDelhiNcr,
  isStartupInDelhiNcr,
  doesJobBelongToStartup,
  isJobFreshWithin21Days,
  isJobCurrentlyActive,
} from "@/lib/startup-radar/hiring";

console.log("=== Startup Location Verification & Source Precedence Unit Tests ===\n");

// ── 1. Address & Coordinate Usability ─────────────────────────────────────────
{
  // Valid addresses
  assert.strictEqual(
    isUsableAddress("91 Spring Road, Koramangala, Bengaluru, Karnataka 560034, India"),
    true,
    "Full physical address with street and pin code is usable"
  );
  assert.strictEqual(
    isUsableAddress("WeWork Galaxy, 43, Residency Road, Ashok Nagar, Bengaluru, Karnataka 560025, India"),
    true,
    "Multi-part building/street address is usable"
  );

  // Invalid addresses
  assert.strictEqual(isUsableAddress(null), false, "null address is not usable");
  assert.strictEqual(isUsableAddress(undefined), false, "undefined address is not usable");
  assert.strictEqual(isUsableAddress(""), false, "empty address is not usable");
  assert.strictEqual(isUsableAddress("   "), false, "whitespace address is not usable");
  assert.strictEqual(isUsableAddress("N/A"), false, "placeholder 'N/A' is not usable");
  assert.strictEqual(isUsableAddress("unknown"), false, "placeholder 'unknown' is not usable");
  assert.strictEqual(isUsableAddress("null"), false, "string 'null' is not usable");

  // Coordinate Usability
  assert.strictEqual(isUsableCoordinate(12.9352), true, "Valid Bengaluru latitude is usable");
  assert.strictEqual(isUsableCoordinate(77.6245), true, "Valid Bengaluru longitude is usable");
  assert.strictEqual(isUsableCoordinate(0), false, "0 coordinate is not usable for business location");
  assert.strictEqual(isUsableCoordinate(null), false, "null coordinate is not usable");
  assert.strictEqual(isUsableCoordinate(undefined), false, "undefined coordinate is not usable");
  assert.strictEqual(isUsableCoordinate(NaN), false, "NaN coordinate is not usable");
  assert.strictEqual(isUsableCoordinate(Infinity), false, "Infinity coordinate is not usable");

  console.log("✅ PASS: Address & coordinate usability rules validated");
}

// ── 2. Location Status Derivation (Truth Table) ────────────────────────────────
{
  // 1. Valid address + valid coordinates => VERIFIED
  const validLoc = deriveLocationStatus({
    address: "91 Spring Road, Koramangala, Bengaluru, Karnataka 560034, India",
    latitude: 12.9352,
    longitude: 77.6245,
  });
  assert.strictEqual(validLoc, "VERIFIED", "address + lat + lng must derive VERIFIED");

  // 2. Missing address only => INCOMPLETE
  const missingAddr = deriveLocationStatus({
    address: null,
    latitude: 12.9352,
    longitude: 77.6245,
  });
  assert.strictEqual(missingAddr, "INCOMPLETE", "missing address with coords must derive INCOMPLETE");

  // 3. Missing coordinates only => INCOMPLETE
  const missingCoords = deriveLocationStatus({
    address: "91 Spring Road, Koramangala, Bengaluru, Karnataka 560034, India",
    latitude: null,
    longitude: null,
  });
  assert.strictEqual(missingCoords, "INCOMPLETE", "missing coordinates with address must derive INCOMPLETE");

  // Missing lat but has lng => INCOMPLETE
  const missingLat = deriveLocationStatus({
    address: "91 Spring Road, Koramangala, Bengaluru, Karnataka 560034, India",
    latitude: null,
    longitude: 77.6245,
  });
  assert.strictEqual(missingLat, "INCOMPLETE", "missing latitude only must derive INCOMPLETE");

  // 4. Missing both address and coordinates => UNVERIFIED
  const missingBoth = deriveLocationStatus({
    address: null,
    latitude: null,
    longitude: null,
  });
  assert.strictEqual(missingBoth, "UNVERIFIED", "missing both address and coords must derive UNVERIFIED");

  // 5. Zero coordinates => INCOMPLETE
  const zeroCoords = deriveLocationStatus({
    address: "91 Spring Road, Koramangala, Bengaluru, Karnataka 560034, India",
    latitude: 0,
    longitude: 0,
  });
  assert.strictEqual(zeroCoords, "INCOMPLETE", "zero coordinates must not be treated as valid coordinates");

  console.log("✅ PASS: Location status derivation truth table matches specifications");
}

// ── 3. Coordinate Bounds and Zero Coordinate Rejection ─────────────────────────
{
  // Latitude bounds [-90, 90]
  assert.strictEqual(isValidCoordinatePair(12.9352, 77.6245), true, "Valid Bengaluru coordinates are accepted");
  assert.strictEqual(isValidCoordinatePair(90.0, 0.1), true, "90.0 latitude is accepted");
  assert.strictEqual(isValidCoordinatePair(-90.0, 0.1), true, "-90.0 latitude is accepted");
  assert.strictEqual(isValidCoordinatePair(120.0, 77.6245), false, "latitude = 120 must be rejected");
  assert.strictEqual(isValidCoordinatePair(-95.0, 77.6245), false, "latitude = -95 must be rejected");

  // Longitude bounds [-180, 180]
  assert.strictEqual(isValidCoordinatePair(12.9352, 180.0), true, "180.0 longitude is accepted");
  assert.strictEqual(isValidCoordinatePair(12.9352, -180.0), true, "-180.0 longitude is accepted");
  assert.strictEqual(isValidCoordinatePair(12.9352, 200.0), false, "longitude = 200 must be rejected");
  assert.strictEqual(isValidCoordinatePair(12.9352, -190.0), false, "longitude = -190 must be rejected");

  // Rejection of (0, 0)
  assert.strictEqual(isValidCoordinatePair(0, 0), false, "0,0 Null Island coordinates must be rejected");

  // Manual pin picker validation
  const validPin = validateManualPin(12.9352, 77.6245);
  assert.strictEqual(validPin.ok, true, "Valid manual pin passes validation");

  const zeroPin = validateManualPin(0, 0);
  assert.strictEqual(zeroPin.ok, false, "0,0 pin fails validation");

  const outOfBoundsPin = validateManualPin(120, 77.6245);
  assert.strictEqual(outOfBoundsPin.ok, false, "Latitude 120 fails validation");

  console.log("✅ PASS: Coordinate bounds and zero coordinate rejections verified");
}

// ── 4. Source Hierarchy & Overwrite Protection ────────────────────────────────
{
  // Priority hierarchy check
  assert.ok(
    LOCATION_SOURCE_PRIORITY.ADMIN > LOCATION_SOURCE_PRIORITY.OFFICIAL_WEBSITE,
    "ADMIN source priority must exceed OFFICIAL_WEBSITE"
  );
  assert.ok(
    LOCATION_SOURCE_PRIORITY.OFFICIAL_WEBSITE > LOCATION_SOURCE_PRIORITY.GEOCODER,
    "OFFICIAL_WEBSITE priority must exceed GEOCODER"
  );
  assert.ok(
    LOCATION_SOURCE_PRIORITY.GEOCODER > LOCATION_SOURCE_PRIORITY.DISCOVERED,
    "GEOCODER priority must exceed DISCOVERED"
  );

  // Overwrite protection rules:
  // 1. ADMIN verified location CANNOT be overwritten by GEOCODER or WEBSITE_HTML
  assert.strictEqual(
    canOverwriteLocation("ADMIN", "GEOCODER"),
    false,
    "GEOCODER cannot overwrite existing ADMIN location"
  );
  assert.strictEqual(
    canOverwriteLocation("ADMIN", "WEBSITE_HTML"),
    false,
    "WEBSITE_HTML cannot overwrite existing ADMIN location"
  );
  assert.strictEqual(
    canOverwriteLocation("MANUAL", "GOOGLE_PLACES"),
    false,
    "GOOGLE_PLACES cannot overwrite existing MANUAL/ADMIN location"
  );

  // 2. ADMIN can overwrite anything
  assert.strictEqual(
    canOverwriteLocation("GEOCODER", "ADMIN"),
    true,
    "ADMIN can overwrite existing GEOCODER location"
  );
  assert.strictEqual(
    canOverwriteLocation("OFFICIAL_WEBSITE", "ADMIN"),
    true,
    "ADMIN can overwrite existing OFFICIAL_WEBSITE location"
  );

  // 3. OFFICIAL_WEBSITE can overwrite GEOCODER or UNVERIFIED
  assert.strictEqual(
    canOverwriteLocation("GEOCODER", "OFFICIAL_WEBSITE"),
    true,
    "OFFICIAL_WEBSITE can overwrite existing GEOCODER location"
  );
  assert.strictEqual(
    canOverwriteLocation("UNVERIFIED", "OFFICIAL_WEBSITE"),
    true,
    "OFFICIAL_WEBSITE can overwrite existing UNVERIFIED location"
  );

  // 4. Equal priority can overwrite
  assert.strictEqual(
    canOverwriteLocation("ADMIN", "ADMIN"),
    true,
    "ADMIN can update existing ADMIN location"
  );

  // 5. Canonicalize location sources
  assert.strictEqual(canonicalizeLocationSource("ADMIN"), "ADMIN");
  assert.strictEqual(canonicalizeLocationSource("MANUAL"), "MANUAL");
  assert.strictEqual(canonicalizeLocationSource("OFFICIAL_WEBSITE"), "OFFICIAL_WEBSITE");
  assert.strictEqual(canonicalizeLocationSource("WEBSITE_HTML"), "WEBSITE_HTML");
  assert.strictEqual(canonicalizeLocationSource("GEOCODER"), "GEOCODER");

  console.log("✅ PASS: Source hierarchy and overwrite protection rules enforced strictly");
}

// ── 5. Hiring Categories Definition ──────────────────────────────────────────
{
  assert.ok(STARTUP_RADAR_CATEGORIES.includes("HIRING_STARTUPS"), "HIRING_STARTUPS is a recognized category");
  assert.ok(STARTUP_RADAR_CATEGORIES.includes("HIRING_VERIFIED"), "HIRING_VERIFIED is a recognized category");
  assert.ok(STARTUP_RADAR_CATEGORIES.includes("HIRING_UNVERIFIED"), "HIRING_UNVERIFIED is a recognized category");

  console.log("✅ PASS: Hiring category filters exist in category registry");
}

// ── 6. Hiring Role Location & Freshness Rules (Section 17 Tests) ─────────────
{

  // 1. Active Delhi NCR role → included
  assert.strictEqual(
    isJobInDelhiNcr({ location: "Gurugram, Haryana, India", city: "Gurugram" }),
    true,
    "Gurugram job must be classified as Delhi NCR"
  );
  assert.strictEqual(
    isJobInDelhiNcr({ location: "Sector 62, Noida, Uttar Pradesh", city: "Noida" }),
    true,
    "Noida job must be classified as Delhi NCR"
  );
  assert.strictEqual(
    isJobInDelhiNcr({ location: "Okhla Phase III, New Delhi, DL, IN", city: "New Delhi" }),
    true,
    "Delhi job must be classified as Delhi NCR"
  );

  // 2. Active Bengaluru role → excluded
  assert.strictEqual(
    isJobInDelhiNcr({ location: "Koramangala, Bengaluru, Karnataka", city: "Bengaluru" }),
    false,
    "Bengaluru job must NOT be classified as Delhi NCR"
  );
  assert.strictEqual(
    isJobInDelhiNcr({ location: "HSR Layout, Bangalore", city: "Bangalore" }),
    false,
    "Bangalore job must NOT be classified as Delhi NCR"
  );

  // 3. Remote-only role without NCR text → excluded
  assert.strictEqual(
    isJobInDelhiNcr({ location: "Remote - India", isRemote: true }),
    false,
    "Plain Remote job without explicit NCR location must NOT be counted as Delhi NCR"
  );
  assert.strictEqual(
    isJobInDelhiNcr({ location: "Remote - United States", isRemote: true }),
    false,
    "Remote US job must NOT be counted as Delhi NCR"
  );

  // 4. Multi-location with NCR → included
  assert.strictEqual(
    isJobInDelhiNcr({ location: "Gurugram, Haryana; Bengaluru, Karnataka" }),
    true,
    "Multi-location job naming Gurugram must be included"
  );

  // 5. Job Freshness (21-day window)
  const freshDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000); // 5 days old
  const staleDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000); // 30 days old
  assert.strictEqual(isJobFreshWithin21Days({ createdAt: freshDate }), true, "5-day old job is fresh within 21d");
  assert.strictEqual(isJobFreshWithin21Days({ createdAt: staleDate }), false, "30-day old job is stale (> 21d)");

  // 6. Job Active status
  assert.strictEqual(isJobCurrentlyActive({ isActive: true, expiresAt: null }), true, "Active unexpired job is active");
  assert.strictEqual(isJobCurrentlyActive({ isActive: false }), false, "Inactive job is not active");
  assert.strictEqual(
    isJobCurrentlyActive({ isActive: true, expiresAt: new Date(Date.now() - 10000) }),
    false,
    "Expired job is not active"
  );

  // 7. Startup ↔ Job Matching
  assert.strictEqual(
    doesJobBelongToStartup({ company: "SalaryBox Technologies Pvt Ltd" }, { name: "SalaryBox" }),
    true,
    "Normalized matching matches corporate suffixes cleanly"
  );
  assert.strictEqual(
    doesJobBelongToStartup({ company: "Unrelated Company" }, { name: "SalaryBox" }),
    false,
    "Non-matching company is rejected"
  );

  console.log("✅ PASS: Hiring role location, freshness, and company matching rules verified");
}

// ── 7. City-Only Rejection & Non-Centroid Enforcements ───────────────────────
{
  // City-only address strings without street evidence derive INCOMPLETE / reject exact physical status
  const cityOnlyLoc = deriveLocationStatus({
    address: "Delhi",
    latitude: 28.6139,
    longitude: 77.2090,
  });
  assert.strictEqual(
    cityOnlyLoc,
    "INCOMPLETE",
    "Bare city name 'Delhi' must derive INCOMPLETE (not VERIFIED exact location)"
  );

  const ncrOnlyLoc = deriveLocationStatus({
    address: "Delhi NCR",
    latitude: 28.6139,
    longitude: 77.2090,
  });
  assert.strictEqual(
    ncrOnlyLoc,
    "INCOMPLETE",
    "Bare label 'Delhi NCR' must derive INCOMPLETE"
  );

  // Full street address + valid coords derives VERIFIED
  const streetLoc = deriveLocationStatus({
    address: "Unit No. 1002, Tower C, Unitech Cyber Park, Sector 39, Gurugram, Haryana 122003",
    latitude: 28.4433,
    longitude: 77.0561,
  });
  assert.strictEqual(streetLoc, "VERIFIED", "Full building/street address with coords derives VERIFIED");

  console.log("✅ PASS: City-only rejection and physical address precision rules enforced");
}

console.log("\n🎉 ALL STARTUP LOCATION & HIRING NCR VERIFICATION UNIT TESTS PASSED SUCCESSFULLY!");
