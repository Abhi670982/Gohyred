import assert from "assert";
import {
  validateAdminAddress,
  deriveQueueStatus,
  isStreetLevelGeocodeCategory,
  adminAddressHash,
  validateManualPin,
  manualPinMatchesAddressCity,
  MAX_ADDRESS_LENGTH,
  MAX_PAGE_SIZE,
  DEFAULT_PAGE_SIZE,
  MAX_SOURCE_URL_LENGTH,
  AUTO_ENRICHMENT_MAX_ATTEMPTS,
} from "../lib/startup-radar/admin-location-validation";
import { normalizeAddressForKey } from "../lib/startup-radar/address";
import { encodeCursor, decodeCursor, buildQueueWhere } from "../lib/startup-radar/admin-location-review";

/**
 * Admin Verified Startup Locations — pure unit tests (no DB, no network).
 *
 *   npx tsx src/tests/admin-location-review.test.ts
 */

console.log("=== ADMIN LOCATION REVIEW UNIT TESTS ===\n");

// ── 1. Valid NCR street addresses are accepted ────────────────────────────
{
  const ok = validateAdminAddress("Plot 7, Sector 144, Noida, Uttar Pradesh 201304");
  assert.ok(ok.ok, "valid sector+PIN address accepted");
  if (ok.ok) {
    assert.strictEqual(ok.city, "Noida");
    assert.strictEqual(ok.postalCode, "201304");
    assert.ok(ok.precision === "EXACT_ADDRESS" || ok.precision === "BUILDING_OFFICE");
  }

  const ggn = validateAdminAddress("Tower A, DLF Cyber City, Phase 2, Gurugram, Haryana 122002, India");
  assert.ok(ggn.ok, "gurugram building address accepted");

  // Gurgaon alias accepted.
  const alias = validateAdminAddress("MG Road, Gurgaon 122001");
  assert.ok(alias.ok && alias.ok && alias.city === "Gurugram", "gurgaon alias → Gurugram");
}

// ── 2. Vague inputs are REJECTED with specific reasons ────────────────────
{
  const cityOnly = validateAdminAddress("Delhi");
  assert.strictEqual(cityOnly.ok, false, "bare city rejected");
  assert.strictEqual(cityOnly.ok ? "" : cityOnly.code, "city_only");

  const cityOnly2 = validateAdminAddress("Noida, Uttar Pradesh");
  assert.strictEqual(cityOnly2.ok, false, "city + state only rejected");

  const pinOnly = validateAdminAddress("201301");
  assert.strictEqual(pinOnly.ok, false, "PIN-only rejected");
  assert.strictEqual(pinOnly.ok ? "" : pinOnly.code, "pin_only");

  const empty = validateAdminAddress("   ");
  assert.strictEqual(empty.ok, false, "empty rejected");
  assert.strictEqual(empty.ok ? "" : empty.code, "empty");

  const company = validateAdminAddress("XYZ Startup Private Limited");
  assert.strictEqual(company.ok, false, "company name only rejected");

  const nonNcr = validateAdminAddress("MG Road, Bengaluru, Karnataka 560001");
  assert.strictEqual(nonNcr.ok, false, "non-NCR city rejected");
  assert.strictEqual(nonNcr.ok ? "" : nonNcr.code, "no_ncr_city");

  const tooLong = validateAdminAddress("A".repeat(MAX_ADDRESS_LENGTH + 1) + " Sector 10 Noida 201301");
  assert.strictEqual(tooLong.ok, false, "oversized input rejected");
}

// ── 3. Queue status derivation ────────────────────────────────────────────
{
  const exhausted = deriveQueueStatus({ enrichmentStatus: "FAILED", adminState: "NONE", attempts: 3, lastErrorCategory: null });
  assert.strictEqual(exhausted.tone, "exhausted", "3 failed attempts → needs manual location");

  const needsReview = deriveQueueStatus({ enrichmentStatus: "FAILED", adminState: "NEEDS_ADMIN_REVIEW", attempts: 5, lastErrorCategory: null });
  assert.strictEqual(needsReview.tone, "exhausted", "NEEDS_ADMIN_REVIEW surfaces as exhausted");

  const retrying = deriveQueueStatus({ enrichmentStatus: "FAILED", adminState: "NONE", attempts: 1, lastErrorCategory: null });
  assert.strictEqual(retrying.tone, "retrying", "early failure still retrying");

  const pending = deriveQueueStatus({ enrichmentStatus: "PENDING", adminState: "NONE", attempts: 0, lastErrorCategory: null });
  assert.strictEqual(pending.tone, "pending", "fresh company → needs location");

  const noEnrichment = deriveQueueStatus({ enrichmentStatus: null, adminState: "NONE", attempts: 0, lastErrorCategory: null });
  assert.strictEqual(noEnrichment.tone, "pending", "missing enrichment row → needs location");
}

// ── 4. Geocoder category guard (fake-marker prevention) ───────────────────
{
  assert.strictEqual(isStreetLevelGeocodeCategory("building"), true, "building ok");
  assert.strictEqual(isStreetLevelGeocodeCategory("office"), true, "office ok");
  assert.strictEqual(isStreetLevelGeocodeCategory("road"), true, "road ok");
  assert.strictEqual(isStreetLevelGeocodeCategory(null), true, "unknown category defers to corroboration gate");
  assert.strictEqual(isStreetLevelGeocodeCategory("city"), false, "city hit rejected");
  assert.strictEqual(isStreetLevelGeocodeCategory("village"), false, "village hit rejected");
  assert.strictEqual(isStreetLevelGeocodeCategory("state"), false, "state hit rejected");
  assert.strictEqual(isStreetLevelGeocodeCategory("administrative"), false, "administrative hit rejected");
}

// ── 5. Idempotency hash is deterministic and structure-sensitive ──────────
{
  const a = adminAddressHash("Plot 7, Sector 144, Noida, Uttar Pradesh 201304");
  const b = adminAddressHash("plot 7 sector 144 noida uttar pradesh 201304");
  assert.strictEqual(a, b, "lexical variants share the idempotency hash");

  const c = adminAddressHash("Plot 7, Sector 10, Noida, Uttar Pradesh 201301");
  assert.notStrictEqual(a, c, "different addresses → different hashes");

  // Delegates to the existing normalizeAddressForKey (same guarantees).
  assert.strictEqual(a, normalizeAddressForKey("Plot 7, Sector 144, Noida, Uttar Pradesh 201304"));
}

// ── 6. Cursor round-trips + rejects garbage ───────────────────────────────
{
  const now = new Date("2026-09-08T10:00:00Z");
  const cur = encodeCursor({ createdAt: now, id: "abc-123" });
  const decoded = decodeCursor(cur);
  assert.ok(decoded);
  assert.strictEqual(decoded!.i, "abc-123");
  assert.strictEqual(new Date(decoded!.c).getTime(), now.getTime());

  assert.strictEqual(decodeCursor(null), null, "null cursor → null");
  assert.strictEqual(decodeCursor("not-a-cursor!!"), null, "garbage cursor → null (falls back to page 1)");
  assert.strictEqual(decodeCursor(Buffer.from(JSON.stringify({ c: "nope", i: 5 })).toString("base64url")), null, "malformed payload → null");
}

// ── 7. Queue filter is relational (no SELECT-then-filter-in-JS) ───────────
{
  const where = buildQueueWhere(null);
  const and = (where as any).AND as any[];
  assert.ok(Array.isArray(and) && and.length === 3, "three eligibility clauses");

  const [noEligible, noManual, notResolved] = and;
  assert.ok((noEligible as any).locations.none.isRadarEligible === true, "excludes startups with radar-eligible location");
  assert.ok((noManual as any).locations.none.source === "MANUAL" && (noManual as any).locations.none.verified === true, "excludes startups with verified manual location");
  assert.ok(
    Array.isArray((notResolved as any).OR) &&
      (notResolved as any).OR.length === 2,
    "requires enrichment missing or not admin-resolved"
  );

  const searched = buildQueueWhere("acme");
  const searchedAnd = (searched as any).AND as any[];
  assert.strictEqual(searchedAnd.length, 3, "search keeps the three eligibility clauses");
  assert.ok((searched as any).name.contains === "acme", "search uses the indexed name field (top-level)");
}

// ── 8. Resource-budget constants are sane ─────────────────────────────────
{
  assert.ok(MAX_PAGE_SIZE === 50, "page size cap 50");
  assert.ok(DEFAULT_PAGE_SIZE === 20, "default page size 20");
  assert.ok(AUTO_ENRICHMENT_MAX_ATTEMPTS === 3, "automation attempts cap 3");
  assert.ok(MAX_SOURCE_URL_LENGTH === 500, "evidence URL cap 500");
}

// ── 9. Manual pin coordinate validation (server-side gate) ───────────────
{
  // Valid NCR points pass and are returned EXACTLY as given (no rounding,
  // no jitter, no shifting).
  const noida = validateManualPin(28.5355, 77.391);
  assert.ok(noida.ok, "Noida point accepted");
  if (noida.ok) {
    assert.strictEqual(noida.latitude, 28.5355, "latitude saved exactly");
    assert.strictEqual(noida.longitude, 77.391, "longitude saved exactly");
  }

  const ggn = validateManualPin(28.4595, 77.0266);
  assert.ok(ggn.ok, "Gurugram point accepted");

  // Missing coordinates.
  assert.strictEqual(validateManualPin(undefined, 77.39).ok, false, "missing lat rejected");
  assert.strictEqual(validateManualPin(28.53, undefined).ok, false, "missing lng rejected");
  assert.strictEqual((validateManualPin(undefined, 77.39) as any).code, "missing_coordinates");

  // Non-numeric / NaN / Infinity.
  assert.strictEqual(validateManualPin("28.5" as any, 77.39).ok, false, "string lat rejected");
  assert.strictEqual(validateManualPin(NaN, 77.39).ok, false, "NaN rejected");
  assert.strictEqual(validateManualPin(28.53, Infinity).ok, false, "Infinity rejected");
  assert.strictEqual((validateManualPin(NaN, 77.39) as any).code, "invalid_coordinates");

  // Out-of-range.
  assert.strictEqual(validateManualPin(91, 77.39).ok, false, "lat > 90 rejected");
  assert.strictEqual(validateManualPin(28.53, 181).ok, false, "lng > 180 rejected");

  // Outside NCR (Mumbai / Bengaluru) — inside geographic range, wrong region.
  const mumbai = validateManualPin(19.076, 72.8777);
  assert.strictEqual(mumbai.ok, false, "Mumbai rejected");
  assert.strictEqual((mumbai as any).code, "not_ncr", "non-NCR → not_ncr");
  const bengaluru = validateManualPin(12.9716, 77.5946);
  assert.strictEqual(bengaluru.ok, false, "Bengaluru rejected");
}

// ── 10. Address↔pin consistency (existing REGIONS bounds, no reverse geocode) ─
{
  // Pin inside the named city → match.
  assert.strictEqual(manualPinMatchesAddressCity(28.5355, 77.391, "Noida"), true, "Noida pin matches Noida address");
  assert.strictEqual(manualPinMatchesAddressCity(28.4595, 77.0266, "Gurugram"), true, "Gurugram pin matches Gurugram address");

  // Pin inside NCR but in a DIFFERENT city → mismatch (reject-worthy).
  assert.strictEqual(manualPinMatchesAddressCity(28.5355, 77.391, "Gurugram"), false, "Noida pin vs Gurugram address → mismatch");

  // Generic/greater envelope or missing city → check skipped (null).
  assert.strictEqual(manualPinMatchesAddressCity(28.6139, 77.209, "Delhi NCR"), null, "generic NCR → skip");
  assert.strictEqual(manualPinMatchesAddressCity(28.6139, 77.209, null), null, "no city → skip");
  assert.strictEqual(manualPinMatchesAddressCity(28.6139, 77.209, "Delhi"), true, "Delhi pin matches Delhi address");

  // Greater Noida maps onto the Noida envelope (closest existing region).
  assert.strictEqual(manualPinMatchesAddressCity(28.55, 77.45, "Greater Noida"), true, "Greater Noida uses Noida bounds");
}

console.log("\n✅ ALL ADMIN LOCATION REVIEW UNIT TESTS PASSED");
