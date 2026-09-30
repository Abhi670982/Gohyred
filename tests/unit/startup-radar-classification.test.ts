import assert from "assert";
import {
  classifyStartupRadarStatus,
  hasValidCoordinates,
  hasValidWebsite,
  isStartupLive,
  isStartupSuspicious,
  isValidCoordinatePair,
  STARTUP_RADAR_CATEGORIES,
  CATEGORY_TABS,
} from "@/lib/startup-radar/classification";

console.log("=== Startup Radar Classification & Admin Subsystem Unit Tests ===\n");

// ── 1. Tab Order and List Verification ──────────────────────────────────────
{
  const expectedOrder = [
    "ALL",
    "VERIFIED",
    "UNVERIFIED",
    "HIRING_STARTUPS",
    "HIRING_VERIFIED",
    "HIRING_UNVERIFIED",
    "UNVERIFIED_WEBSITE",
    "MISSING_ADDRESS",
    "SUSPICIOUS",
    "HISTORY",
  ];

  assert.deepStrictEqual(
    [...STARTUP_RADAR_CATEGORIES],
    expectedOrder,
    "STARTUP_RADAR_CATEGORIES must be in exact specified order"
  );

  assert.deepStrictEqual(
    CATEGORY_TABS.map((t) => t.id),
    expectedOrder,
    "CATEGORY_TABS must match the exact categories in fixed order"
  );
  console.log("✅ PASS: Tab navigation order is fixed and strictly matches 1..10");
}

// ── 2. Category Classification Truth Table (Per Section 32 Requirements) ────
{
  // 1. website + lat + lng => VERIFIED
  const t1 = classifyStartupRadarStatus({
    website: "https://example.com",
    latitude: 28.5355,
    longitude: 77.391,
  });
  assert.strictEqual(t1, "VERIFIED", "website + lat + lng must be VERIFIED");

  // 2. no website + no lat + no lng => UNVERIFIED
  const t2 = classifyStartupRadarStatus({
    website: null,
    latitude: null,
    longitude: null,
  });
  assert.strictEqual(t2, "UNVERIFIED", "no website + no lat + no lng must be UNVERIFIED");

  // Empty string website
  const t2b = classifyStartupRadarStatus({
    website: "   ",
    latitude: null,
    longitude: null,
  });
  assert.strictEqual(t2b, "UNVERIFIED", "blank website + no coords must be UNVERIFIED");

  // 3. no website + lat + lng => UNVERIFIED WEBSITE
  const t3 = classifyStartupRadarStatus({
    website: null,
    latitude: 28.5355,
    longitude: 77.391,
  });
  assert.strictEqual(t3, "UNVERIFIED_WEBSITE", "no website + lat + lng must be UNVERIFIED_WEBSITE");

  // 4. website + no lat + no lng => MISSING ADDRESS
  const t4 = classifyStartupRadarStatus({
    website: "https://company.io",
    latitude: null,
    longitude: null,
  });
  assert.strictEqual(t4, "MISSING_ADDRESS", "website + no lat + no lng must be MISSING_ADDRESS");

  // 5. website + lat + no lng => MISSING ADDRESS
  const t5 = classifyStartupRadarStatus({
    website: "https://company.io",
    latitude: 28.61,
    longitude: null,
  });
  assert.strictEqual(t5, "MISSING_ADDRESS", "website + lat + no lng must be MISSING_ADDRESS");

  // 6. website + no lat + lng => MISSING ADDRESS
  const t6 = classifyStartupRadarStatus({
    website: "https://company.io",
    latitude: null,
    longitude: 77.2,
  });
  assert.strictEqual(t6, "MISSING_ADDRESS", "website + no lat + lng must be MISSING_ADDRESS");

  // 7. no website + lat + no lng => UNVERIFIED
  const t7 = classifyStartupRadarStatus({
    website: null,
    latitude: 28.61,
    longitude: null,
  });
  assert.strictEqual(t7, "UNVERIFIED", "no website + lat + no lng must be UNVERIFIED");

  // 8. no website + no lat + lng => UNVERIFIED
  const t8 = classifyStartupRadarStatus({
    website: null,
    latitude: null,
    longitude: 77.2,
  });
  assert.strictEqual(t8, "UNVERIFIED", "no website + no lat + lng must be UNVERIFIED");

  console.log("✅ PASS: All 8 category classification truth table cases match exact specifications");
}

// ── 3. Mutually Exclusive Core Categories Partitioning ──────────────────────
{
  const samples = [
    { website: "https://a.com", latitude: 28.5, longitude: 77.3 },
    { website: null, latitude: null, longitude: null },
    { website: null, latitude: 28.5, longitude: 77.3 },
    { website: "https://b.com", latitude: null, longitude: null },
    { website: "https://c.com", latitude: 28.5, longitude: null },
    { website: null, latitude: null, longitude: 77.3 },
  ];

  for (const sample of samples) {
    const cat = classifyStartupRadarStatus(sample);
    assert.ok(
      ["VERIFIED", "UNVERIFIED", "UNVERIFIED_WEBSITE", "MISSING_ADDRESS"].includes(cat),
      `Sample classified into valid core category: ${cat}`
    );
  }
  console.log("✅ PASS: Core categories are mutually exclusive and well-defined");
}

// ── 4. Live Status vs Data Quality Classification Separation ────────────────
{
  // Verified but offline (isRadarEligible = false)
  const verifiedOffline = isStartupLive({
    website: "https://example.com",
    latitude: 28.5355,
    longitude: 77.391,
    isRadarEligible: false,
    isDeleted: false,
  });
  assert.strictEqual(verifiedOffline, false, "VERIFIED + isRadarEligible:false must be OFFLINE");

  // Verified and Live (isRadarEligible = true)
  const verifiedLive = isStartupLive({
    website: "https://example.com",
    latitude: 28.5355,
    longitude: 77.391,
    isRadarEligible: true,
    isDeleted: false,
  });
  assert.strictEqual(verifiedLive, true, "VERIFIED + isRadarEligible:true must be LIVE");

  // Soft-deleted is always OFFLINE
  const deletedOffline = isStartupLive({
    website: "https://example.com",
    latitude: 28.5355,
    longitude: 77.391,
    isRadarEligible: true,
    isDeleted: true,
  });
  assert.strictEqual(deletedOffline, false, "Soft-deleted startup must be OFFLINE even if eligible");

  // Missing coordinates can NEVER be live
  const missingCoordsLive = isStartupLive({
    website: "https://example.com",
    latitude: null,
    longitude: null,
    isRadarEligible: true,
    isDeleted: false,
  });
  assert.strictEqual(missingCoordsLive, false, "Startup missing coordinates can NEVER be LIVE");

  console.log("✅ PASS: Live status is decoupled from data-quality classification");
}

// ── 5. Exact Coordinate Validation ──────────────────────────────────────────
{
  const exactLat = 28.5355432;
  const exactLng = 77.3910876;

  assert.strictEqual(isValidCoordinatePair(exactLat, exactLng), true, "High precision float coordinates are valid");
  assert.strictEqual(isValidCoordinatePair(91.0, 77.0), false, "Latitude > 90 must be invalid");
  assert.strictEqual(isValidCoordinatePair(28.0, 181.0), false, "Longitude > 180 must be invalid");
  assert.strictEqual(isValidCoordinatePair(NaN, 77.0), false, "NaN latitude is invalid");
  assert.strictEqual(isValidCoordinatePair(null, 77.0), false, "null latitude is invalid");

  console.log("✅ PASS: Exact coordinate validator enforces finite geographic bounds");
}

// ── 6. Suspicious Startup Detection ─────────────────────────────────────────
{
  const cleanStartup = {
    website: "https://legit.com",
    latitude: 28.5,
    longitude: 77.3,
    isSuspiciousWebsite: false,
    isSuspiciousLocation: false,
    needsReviewReason: null,
  };
  assert.strictEqual(isStartupSuspicious(cleanStartup), false, "Clean startup is not suspicious");

  const suspectSite = { ...cleanStartup, isSuspiciousWebsite: true };
  assert.strictEqual(isStartupSuspicious(suspectSite), true, "isSuspiciousWebsite:true triggers suspicious");

  const suspectLoc = { ...cleanStartup, isSuspiciousLocation: true };
  assert.strictEqual(isStartupSuspicious(suspectLoc), true, "isSuspiciousLocation:true triggers suspicious");

  const flagged = { ...cleanStartup, needsReviewReason: "Address inconsistency" };
  assert.strictEqual(isStartupSuspicious(flagged), true, "needsReviewReason triggers suspicious");

  console.log("✅ PASS: Suspicious checks work orthogonally across website and location dimensions");
}

console.log("\n✅ ALL STARTUP RADAR CLASSIFICATION UNIT TESTS PASSED!");
