import assert from "assert";
import {
  isDelhiNcrLocationString,
  isPointInStartupRadarRegion,
  isValidCoordinate,
  isStartupRadarLocationAllowed,
  getCityCoordinates,
} from "@/lib/startup-radar/geography";

async function runTests() {
  console.log("------------------------------------------------------------");
  console.log("Startup Radar — Geographic Rules Tests");
  console.log("------------------------------------------------------------");

  // ── Location-string rules ───────────────────────────────────────────────
  const allowed: string[] = [
    "Delhi, India",
    "New Delhi, India",
    "Gurugram, Haryana, India",
    "Gurgaon, Haryana, India",
    "Noida, Uttar Pradesh, India",
    "Greater Noida, Uttar Pradesh, India",
    "Faridabad, Haryana, India",
    "Ghaziabad, Uttar Pradesh, India",
    "Delhi NCR, India",
    "Delhi NCR",
    "Delhi / Remote", // explicit NCR city wins over remote suffix
    "Remote - Delhi",
    "DL, IN", // Indeed code with Indian context
    "New Delhi, DL, IN",
  ];
  for (const loc of allowed) {
    assert.strictEqual(
      isDelhiNcrLocationString(loc),
      true,
      `Expected "${loc}" to be Delhi NCR`
    );
  }
  console.log(`✅ Allowed locations: ${allowed.length} passed`);

  const rejected: string[] = [
    "Delhi / Bangalore",
    "Delhi / Chennai",
    "Remote - India",
    "India",
    "Anywhere in India",
    "Multiple Locations",
    "Pan India",
    "Hybrid - India",
    "Manila, NCR, Philippines", // bare NCR must have Indian context
    "Bengaluru; Gurugram", // multi-metro → ambiguous
    "Bangalore, IND; Gurgaon, IND; Mumbai, IND",
    "San Francisco",
    "Worldwide",
    "Miamisburg, OH",
    "Remote",
    "Hyderabad, Telangana, India",
  ];
  for (const loc of rejected) {
    assert.strictEqual(
      isDelhiNcrLocationString(loc),
      false,
      `Expected "${loc}" to NOT be Delhi NCR`
    );
  }
  console.log(`✅ Rejected locations: ${rejected.length} passed`);

  // ── Coordinate rules ────────────────────────────────────────────────────
  assert.strictEqual(isPointInStartupRadarRegion(28.6139, 77.2090), true); // Delhi
  assert.strictEqual(isPointInStartupRadarRegion(28.4595, 77.0266), true); // Gurugram
  assert.strictEqual(isPointInStartupRadarRegion(28.5355, 77.3910), true); // Noida
  assert.strictEqual(isPointInStartupRadarRegion(12.9625654, 77.7171063), false); // Bangalore
  assert.strictEqual(isPointInStartupRadarRegion(19.076, 72.8777), false); // Mumbai
  assert.strictEqual(isPointInStartupRadarRegion(13.0827, 80.2707), false); // Chennai
  assert.strictEqual(isPointInStartupRadarRegion(28.6, 77.9), false); // east of NCR
  assert.strictEqual(isPointInStartupRadarRegion(28.1, 77.2), false); // south of NCR
  assert.strictEqual(isPointInStartupRadarRegion(NaN, 77.2), false);
  assert.strictEqual(isPointInStartupRadarRegion(28.6, Infinity), false);
  assert.strictEqual(isPointInStartupRadarRegion(null, null), false);
  assert.strictEqual(isValidCoordinate(28.6, 77.2), true);
  assert.strictEqual(isValidCoordinate(NaN, 77.2), false);
  console.log("✅ Coordinate region rules passed");

  // ── Combined eligibility gate ───────────────────────────────────────────
  // Out-of-region coords → ineligible regardless of text
  assert.strictEqual(
    isStartupRadarLocationAllowed({ city: "Delhi", latitude: 12.96, longitude: 77.71 }),
    false
  );
  // In-region coords + NCR text → eligible
  assert.strictEqual(
    isStartupRadarLocationAllowed({ city: "Delhi", latitude: 28.6139, longitude: 77.209 }),
    true
  );
  // In-region coords but non-NCR text → ineligible (text is authoritative too)
  assert.strictEqual(
    isStartupRadarLocationAllowed({ city: "Bangalore", latitude: 28.6139, longitude: 77.209 }),
    false
  );
  // No coords, NCR text → eligible (unlocated but allowed)
  assert.strictEqual(
    isStartupRadarLocationAllowed({ city: "Gurugram" }),
    true
  );
  // No coords, no text → eligible by default (no evidence against)
  assert.strictEqual(
    isStartupRadarLocationAllowed({}),
    true
  );
  console.log("✅ Combined eligibility gate passed");

  // ── City coordinate lookup ──────────────────────────────────────────────
  assert.deepStrictEqual(getCityCoordinates("Delhi"), { lat: 28.6139, lng: 77.2090 });
  assert.deepStrictEqual(getCityCoordinates("GURGAON"), { lat: 28.4595, lng: 77.0266 });
  assert.strictEqual(getCityCoordinates("Bangalore"), null); // not an NCR city
  console.log("✅ City coordinate lookup passed");

  console.log("------------------------------------------------------------");
  console.log("ALL STARTUP RADAR GEOGRAPHY TESTS PASSED ✅");
  console.log("------------------------------------------------------------");
}

runTests().catch((err) => {
  console.error("❌ Startup Radar geography test failed:", err);
  process.exit(1);
});