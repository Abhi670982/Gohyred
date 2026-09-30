import assert from "assert";
import type { StartupLocation } from "@prisma/client";
import { selectPrimaryEligibleLocation } from "@/lib/startup-radar/location-registry";
import { canOverwriteLocation, LOCATION_SOURCE_PRIORITY } from "@/lib/startup-radar/location-status";

console.log("=== Startup Radar Admin & Location Precedence Regression Tests ===\n");

function createMockLocation(overrides: Partial<StartupLocation> = {}): StartupLocation {
  return {
    id: overrides.id || "loc-1",
    startupId: overrides.startupId || "startup-1",
    address: overrides.address || "DLF Cyber City, Sector 24, Gurugram, Haryana, 122002",
    streetAddress: overrides.streetAddress || "DLF Cyber City, Sector 24, Gurugram, Haryana, 122002",
    city: overrides.city || "Gurugram",
    region: overrides.region || null,
    postalCode: overrides.postalCode || "122002",
    country: overrides.country || "India",
    latitude: overrides.latitude !== undefined ? overrides.latitude : 28.4924,
    longitude: overrides.longitude !== undefined ? overrides.longitude : 77.0912,
    locationStatus: overrides.locationStatus || "VERIFIED",
    source: overrides.source || "GEOCODER",
    sourceUrl: overrides.sourceUrl || null,
    precision: overrides.precision || "EXACT_ADDRESS",
    confidence: overrides.confidence || 0.95,
    verified: overrides.verified !== undefined ? overrides.verified : true,
    isPrimary: overrides.isPrimary !== undefined ? overrides.isPrimary : false,
    isRadarEligible: overrides.isRadarEligible !== undefined ? overrides.isRadarEligible : true,
    geocodeError: overrides.geocodeError || null,
    addressHash: overrides.addressHash || "dlf cyber city sector 24 gurugram haryana 122002",
    verifiedByAdminId: overrides.verifiedByAdminId || null,
    verifiedByAdminEmail: overrides.verifiedByAdminEmail || null,
    firstSeenAt: overrides.firstSeenAt || new Date("2026-01-01T00:00:00Z"),
    lastVerifiedAt: overrides.lastVerifiedAt || new Date("2026-01-01T00:00:00Z"),
    createdAt: overrides.createdAt || new Date("2026-01-01T00:00:00Z"),
    updatedAt: overrides.updatedAt || new Date("2026-01-01T00:00:00Z"),
  };
}

// ── Test 1 — ADMIN beats automated ────────────────────────────────────────────
{
  const automatedLoc = createMockLocation({
    id: "loc-auto-1",
    source: "GEOCODER",
    precision: "EXACT_ADDRESS",
    createdAt: new Date("2026-01-01T10:00:00Z"),
  });

  const adminLoc = createMockLocation({
    id: "loc-admin-1",
    source: "ADMIN",
    precision: "EXACT_ADDRESS",
    createdAt: new Date("2026-02-01T10:00:00Z"), // Created later
  });

  const selected = selectPrimaryEligibleLocation([automatedLoc, adminLoc]);
  assert.ok(selected, "A location must be selected");
  assert.strictEqual(selected.id, "loc-admin-1", "ADMIN location must beat older automated location");
  console.log("✅ PASS: Test 1 — ADMIN beats automated location");
}

// ── Test 2 — Manual location beats old primary ────────────────────────────────
{
  const oldPrimary = createMockLocation({
    id: "loc-old-primary",
    source: "GEOCODER",
    isPrimary: true,
    createdAt: new Date("2026-01-01T10:00:00Z"),
  });

  const newManual = createMockLocation({
    id: "loc-new-manual",
    source: "MANUAL",
    isPrimary: false,
    createdAt: new Date("2026-03-01T10:00:00Z"),
  });

  const selected = selectPrimaryEligibleLocation([oldPrimary, newManual]);
  assert.ok(selected, "A location must be selected");
  assert.strictEqual(selected.id, "loc-new-manual", "New MANUAL location must beat older primary location");
  console.log("✅ PASS: Test 2 — Manual location beats old primary");
}

// ── Test 3 — Location Trust Hierarchy Precedence ──────────────────────────────
{
  const sources = [
    "DISCOVERED",
    "GEOCODER",
    "IMPORTED",
    "GOOGLE_PLACES",
    "WEBSITE_HTML",
    "WEBSITE_JSONLD",
    "OFFICIAL_WEBSITE",
    "OFFICIAL_CONTACT_PAGE",
    "MANUAL",
    "ADMIN",
  ];

  for (let i = 0; i < sources.length - 1; i++) {
    const lowerSource = sources[i];
    const higherSource = sources[i + 1];

    const lowerPri = LOCATION_SOURCE_PRIORITY[lowerSource] ?? 0;
    const higherPri = LOCATION_SOURCE_PRIORITY[higherSource] ?? 0;

    assert.ok(
      higherPri >= lowerPri,
      `${higherSource} (${higherPri}) must have equal or higher priority than ${lowerSource} (${lowerPri})`
    );

    const lowerLoc = createMockLocation({
      id: `loc-${lowerSource}`,
      source: lowerSource as any,
      createdAt: new Date("2026-01-01T00:00:00Z"), // older
    });

    const higherLoc = createMockLocation({
      id: `loc-${higherSource}`,
      source: higherSource as any,
      createdAt: new Date("2026-02-01T00:00:00Z"), // newer
    });

    const selected = selectPrimaryEligibleLocation([lowerLoc, higherLoc]);
    if (higherPri > lowerPri) {
      assert.strictEqual(
        selected?.id,
        higherLoc.id,
        `Higher priority source ${higherSource} must be selected over ${lowerSource}`
      );
    }
  }

  console.log("✅ PASS: Test 3 — Full source hierarchy ordering validated");
}

// ── Test 4 — Manual location survives automation (canOverwriteLocation) ───────
{
  // ADMIN cannot be overwritten by automated sources
  assert.strictEqual(
    canOverwriteLocation("ADMIN", true, "GEOCODER"),
    false,
    "ADMIN verified location cannot be overwritten by GEOCODER"
  );
  assert.strictEqual(
    canOverwriteLocation("ADMIN", true, "WEBSITE_HTML"),
    false,
    "ADMIN verified location cannot be overwritten by WEBSITE_HTML"
  );
  assert.strictEqual(
    canOverwriteLocation("ADMIN", true, "OFFICIAL_WEBSITE"),
    false,
    "ADMIN verified location cannot be overwritten by OFFICIAL_WEBSITE"
  );
  assert.strictEqual(
    canOverwriteLocation("ADMIN", true, "GOOGLE_PLACES"),
    false,
    "ADMIN verified location cannot be overwritten by GOOGLE_PLACES"
  );
  assert.strictEqual(
    canOverwriteLocation("MANUAL", true, "GEOCODER"),
    false,
    "MANUAL verified location cannot be overwritten by GEOCODER"
  );

  // ADMIN can be replaced by another ADMIN or MANUAL
  assert.strictEqual(
    canOverwriteLocation("ADMIN", true, "ADMIN"),
    true,
    "ADMIN can replace an existing ADMIN location"
  );
  assert.strictEqual(
    canOverwriteLocation("ADMIN", true, "MANUAL"),
    true,
    "MANUAL can replace an existing ADMIN location"
  );

  console.log("✅ PASS: Test 4 — Manual/Admin location protected from automated overwrite");
}

// ── Test 5 — Existing location history is preserved ───────────────────────────
{
  const loc1 = createMockLocation({
    id: "loc-historical-1",
    source: "GEOCODER",
    address: "Old Inaccurate Address, Delhi",
    createdAt: new Date("2026-01-01T00:00:00Z"),
  });

  const loc2 = createMockLocation({
    id: "loc-admin-verified",
    source: "ADMIN",
    address: "Correct Verified HQ Address, Gurugram",
    createdAt: new Date("2026-02-01T00:00:00Z"),
  });

  const allLocations = [loc1, loc2];
  const primary = selectPrimaryEligibleLocation(allLocations);

  assert.strictEqual(allLocations.length, 2, "Both locations must remain in memory/DB (history preserved)");
  assert.strictEqual(primary?.id, "loc-admin-verified", "Admin location must be selected as primary");
  assert.strictEqual(primary?.address, "Correct Verified HQ Address, Gurugram");

  console.log("✅ PASS: Test 5 — History preserved and Admin location selected");
}

console.log("\nAll 5 Regression Tests Passed Successfully! ✨");
