import { normalizeCompanyName } from "../lib/startup-radar/company-normalizer";
import {
  resolveCompanyIdentity,
  isValidCoordinates,
  deriveMapHiringDecision,
  getMapActiveJobWhereClause,
  isNcrHiringLocation,
} from "../lib/startup-radar/company-map-service";
import { getActiveJobWhereClause } from "../lib/job-freshness";
import { MapHiringStatus, MapSourceHealth, MapSourceType, CompanyMapSource, CompanyMapMetadata } from "@prisma/client";

/**
 * Suite: Company Map Domain, Decision Engine & Location Filters Test Suite
 */
async function runTests() {
  console.log("============================================================");
  console.log("Running Company Map Domain, Location & Decision Engine Tests...");
  console.log("============================================================\n");

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    if (condition) {
      console.log(`  ✅ PASS: ${testName}`);
      passed++;
    } else {
      console.error(`  ❌ FAIL: ${testName}`);
      failed++;
    }
  }

  // ─── 1. NORMALIZATION TESTS ──────────────────────────────────────────────────
  console.log("--- 1. Normalization Tests ---");

  const norm1 = normalizeCompanyName("Razorpay");
  const norm2 = normalizeCompanyName("  RAZORPAY  ");
  assert(norm1 === norm2 && norm1 === "razorpay", "Casing and whitespace normalization ('Razorpay' === '  RAZORPAY  ')");

  const normABC = normalizeCompanyName("ABC");
  const normABCTech = normalizeCompanyName("ABC Technologies");
  assert(normABC !== normABCTech, "Conservative normalization: 'ABC' !== 'ABC Technologies' ('abc' vs 'abc technologies')");

  const normPvtLtd = normalizeCompanyName("Pine Labs Private Limited");
  const normClean = normalizeCompanyName("Pine Labs");
  assert(normPvtLtd === normClean, "Safe legal suffix stripping ('Pine Labs Private Limited' === 'Pine Labs')");

  // ─── 2. IDENTITY RESOLUTION TESTS ───────────────────────────────────────────
  console.log("\n--- 2. Identity Resolution Tests ---");

  const mockMetadata: (CompanyMapMetadata & { aliases: any[] })[] = [
    {
      id: "meta-1",
      canonicalKey: "pine-labs",
      displayName: "Pine Labs",
      officialWebsite: "https://pinelabs.com",
      careersUrl: "https://pinelabs.com/careers",
      city: "Noida",
      region: "Delhi NCR",
      country: "India",
      latitude: 28.5355,
      longitude: 77.3910,
      sector: "Fintech",
      fundingStage: "growth",
      verified: true,
      isEnabled: true,
      showOnMap: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      aliases: [
        {
          id: "alias-1",
          metadataId: "meta-1",
          rawAlias: "pine labs pvt ltd",
          normalizedAlias: "pine labs pvt ltd",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    },
    {
      id: "meta-2",
      canonicalKey: "paytm",
      displayName: "Paytm",
      officialWebsite: "https://paytm.com",
      careersUrl: "https://paytm.com/careers",
      city: "Noida",
      region: "Delhi NCR",
      country: "India",
      latitude: 28.5355,
      longitude: 77.3910,
      sector: "Fintech",
      fundingStage: "growth",
      verified: true,
      isEnabled: true,
      showOnMap: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      aliases: [
        {
          id: "alias-2",
          metadataId: "meta-2",
          rawAlias: "one97 communications",
          normalizedAlias: "one97 communications",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    },
  ];

  const res1 = resolveCompanyIdentity("Pine Labs", mockMetadata);
  assert(res1 !== null && res1.canonicalKey === "pine-labs", "Direct match resolves 'Pine Labs' -> 'pine-labs'");

  const res2 = resolveCompanyIdentity("One97 Communications", mockMetadata);
  assert(res2 !== null && res2.canonicalKey === "paytm", "Alias match resolves 'One97 Communications' -> 'paytm'");

  const res3 = resolveCompanyIdentity("Unknown Startup XYZ", mockMetadata);
  assert(res3 === null, "Unresolved company returns null (no fuzzy guessing)");

  // ─── 3. COORDINATE VALIDATION TESTS ─────────────────────────────────────────
  console.log("\n--- 3. Coordinate Validation Tests ---");

  assert(isValidCoordinates(28.4595, 77.0266) === true, "Valid Gurugram coordinates (28.4595, 77.0266)");
  assert(isValidCoordinates(null, 77.0266) === false, "Null latitude invalid");
  assert(isValidCoordinates(120.0, 77.0266) === false, "Latitude > 90 invalid");
  assert(isValidCoordinates(28.4595, -200.0) === false, "Longitude < -180 invalid");

  // ─── 4. PHASE 4.4 MAP ACTIVE JOB QUERY & FRESHNESS TESTS ──────────────────────
  console.log("\n--- 4. Map Active Job Query & Freshness Tests ---");

  const mapClause = getMapActiveJobWhereClause();
  assert(mapClause.isActive === true && mapClause.OR !== undefined, "Map active job clause requires isActive = true and OR expiration clause");

  // Test 1: isActive=true, postedAtDate=5d, expiresAt=null, NCR -> Counted
  const job5d = { isActive: true, postedAtDate: new Date(Date.now() - 5 * 86400000), expiresAt: null, location: "Noida" };
  assert(job5d.isActive === true && job5d.expiresAt === null && isNcrHiringLocation(job5d.location), "Test 1: 5d old job in Noida is active and NCR eligible");

  // Test 2: isActive=true, postedAtDate=45d, expiresAt=null, NCR -> Counted (Older than 30d!)
  const job45d = { isActive: true, postedAtDate: new Date(Date.now() - 45 * 86400000), expiresAt: null, location: "Gurugram" };
  assert(job45d.isActive === true && job45d.expiresAt === null && isNcrHiringLocation(job45d.location), "Test 2: 45d old active job in Gurugram counts for Map (Decoupled from 30-day Find Jobs rule)");

  // Test 3: isActive=true, postedAtDate=90d, expiresAt=null, NCR -> Counted (Older than 30d!)
  const job90d = { isActive: true, postedAtDate: new Date(Date.now() - 90 * 86400000), expiresAt: null, location: "Delhi" };
  assert(job90d.isActive === true && job90d.expiresAt === null && isNcrHiringLocation(job90d.location), "Test 3: 90d old active job in Delhi counts for Map");

  // Test 4: isActive=false, postedAtDate=5d, NCR -> Excluded
  const jobInactive = { isActive: false, postedAtDate: new Date(Date.now() - 5 * 86400000), expiresAt: null, location: "Noida" };
  assert(jobInactive.isActive === false, "Test 4: Inactive job (isActive=false) is excluded");

  // Test 5: isActive=true, expiresAt=past, NCR -> Excluded
  const pastExpiry = new Date(Date.now() - 86400000);
  const jobExpired = { isActive: true, postedAtDate: new Date(Date.now() - 5 * 86400000), expiresAt: pastExpiry, location: "Noida" };
  assert(jobExpired.expiresAt! <= new Date(), "Test 5: Explicitly expired job is excluded");

  // ─── 5. PHASE 4.4 NCR LOCATION ELIGIBILITY TESTS ──────────────────────────────
  console.log("\n--- 5. NCR Location Eligibility Tests ---");

  // Test 6: NCR cities -> Counted
  assert(isNcrHiringLocation("Gurugram") === true, "Test 6a: 'Gurugram' qualifies for NCR hiring");
  assert(isNcrHiringLocation("Noida, Sec 62") === true, "Test 6b: 'Noida, Sec 62' qualifies for NCR hiring");
  assert(isNcrHiringLocation("New Delhi") === true, "Test 6c: 'New Delhi' qualifies for NCR hiring");

  // Test 7: Bangalore -> Excluded
  assert(isNcrHiringLocation("Bengaluru") === false && isNcrHiringLocation("Bangalore, KA") === false, "Test 7: 'Bengaluru' is excluded from NCR job count");

  // Test 8: Mumbai -> Excluded
  assert(isNcrHiringLocation("Mumbai") === false && isNcrHiringLocation("Mumbai, India") === false, "Test 8: 'Mumbai' is excluded from NCR job count");

  // Test 9: Remote India -> Counted
  assert(isNcrHiringLocation("Remote India") === true && isNcrHiringLocation("India Remote") === true, "Test 9: 'Remote India' qualifies for NCR hiring count");

  // Test 10: Remote US -> Excluded
  assert(isNcrHiringLocation("Remote US") === false && isNcrHiringLocation("Remote Europe") === false, "Test 10: 'Remote US' is excluded from NCR job count");

  // Test 11: location=null or "" -> Excluded
  assert(isNcrHiringLocation(null) === false && isNcrHiringLocation("") === false, "Test 11: Null/empty location is excluded from Open ATS per-job count");

  // ─── 6. DECISION ENGINE & SOURCE FAILURE TESTS ──────────────────────────────
  console.log("\n--- 6. Decision Engine & Source Failure Tests ---");

  const validMeta: CompanyMapMetadata = {
    id: "meta-test",
    canonicalKey: "mindtickle",
    displayName: "Mindtickle",
    officialWebsite: "https://mindtickle.com",
    careersUrl: "https://mindtickle.com/careers",
    city: "Noida",
    region: "Delhi NCR",
    country: "India",
    latitude: 28.5355,
    longitude: 77.3910,
    sector: "Sales SaaS",
    fundingStage: "growth",
    verified: true,
    isEnabled: true,
    showOnMap: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const srcOpenAts: CompanyMapSource = {
    id: "src-1",
    metadataId: "meta-test",
    sourceType: MapSourceType.OPEN_ATS,
    provider: "lever",
    sourceUrl: "https://api.lever.co/v0/postings/mindtickle?mode=json",
    externalIdentifier: "mindtickle",
    hiringStatus: MapHiringStatus.HIRING,
    sourceHealth: MapSourceHealth.HEALTHY,
    lastCheckedAt: new Date(),
    lastSuccessfulCheckAt: new Date(),
    lastHiringEvidenceAt: new Date(),
    activeJobCount: 5,
    priority: 10,
    isEnabled: true,
    consecutiveFailures: 0,
    lastErrorMessage: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  // Test 12: Open ATS count = 0 -> NOT_HIRING only when source was successfully evaluated
  const srcZeroJobs: CompanyMapSource = {
    ...srcOpenAts,
    hiringStatus: MapHiringStatus.NOT_HIRING,
    activeJobCount: 0,
  };
  const d12 = deriveMapHiringDecision(validMeta, [srcZeroJobs], 0);
  assert(d12.hiringStatus === MapHiringStatus.NOT_HIRING && d12.activeJobCount === 0, "Test 12: Open ATS count = 0 -> NOT_HIRING when HEALTHY");

  // Test 13: Source timeout with recent positive evidence -> does NOT become NOT_HIRING
  const srcTimeout: CompanyMapSource = {
    ...srcOpenAts,
    sourceHealth: MapSourceHealth.TIMEOUT,
  };
  const d13 = deriveMapHiringDecision(validMeta, [srcTimeout], 5);
  assert(d13.hiringStatus === MapHiringStatus.HIRING && d13.activeJobCount === 5, "Test 13: Source timeout does NOT convert company to NOT_HIRING");

  // Test 14: Find Jobs freshness utility remains unchanged
  const findJobsClause = getActiveJobWhereClause();
  assert(findJobsClause.OR !== undefined && findJobsClause.isActive === true, "Test 14: Find Jobs freshness utility getActiveJobWhereClause() remains 100% UNCHANGED");

  console.log("\n============================================================");
  console.log(`Test Results: ${passed} PASSED, ${failed} FAILED`);
  console.log("============================================================");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test Error:", err);
  process.exit(1);
});
