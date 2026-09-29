import assert from "node:assert/strict";
import {
  STARTUP_RADAR_MAX_JOB_AGE_DAYS,
  getStartupRadarActiveJobWhereClause,
} from "@/lib/startup-radar/job-freshness";

console.log("=== Startup Radar Freshness & Scalability Unit Tests ===");

// Test 1: Constant verification
assert.strictEqual(
  STARTUP_RADAR_MAX_JOB_AGE_DAYS,
  21,
  "STARTUP_RADAR_MAX_JOB_AGE_DAYS must be exactly 21 days per FRESH-01"
);
console.log("✅ PASS: STARTUP_RADAR_MAX_JOB_AGE_DAYS is 21");

// Test 2: Standard WHERE clause structure
const where = getStartupRadarActiveJobWhereClause();
assert.strictEqual(where.isActive, true, "Must filter isActive: true");
assert.ok(where.createdAt, "Must have createdAt filter");
assert.ok(where.createdAt.gte instanceof Date, "createdAt.gte must be a Date");

const now = Date.now();
const diffDays = (now - (where.createdAt.gte as Date).getTime()) / (1000 * 60 * 60 * 24);
assert.ok(
  Math.abs(diffDays - 21) < 0.01,
  `createdAt cutoff must be 21 days in the past (got ${diffDays.toFixed(2)} days)`
);
console.log("✅ PASS: getStartupRadarActiveJobWhereClause calculates 21-day createdAt boundary");

// Test 3: Combination with additional where conditions
const combinedWhere = getStartupRadarActiveJobWhereClause({
  normalizedCompany: { in: ["zomato", "swiggy"] },
});

assert.ok(combinedWhere.AND, "Combined where clause must wrap in AND");
assert.strictEqual(combinedWhere.AND.length, 2, "Combined where clause must have 2 conditions");
console.log("✅ PASS: getStartupRadarActiveJobWhereClause merges additional conditions safely");

console.log("\n✅ ALL STARTUP RADAR FRESHNESS & SCALABILITY UNIT TESTS PASSED");
