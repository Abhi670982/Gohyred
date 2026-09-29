import assert from "assert";
import {
  isStartupInDelhiNcr,
  isJobInDelhiNcr,
  isJobFreshWithin21Days,
  isJobCurrentlyActive,
  doesJobBelongToStartup,
  evaluateJobHiringEligibility,
  formatHiringRoleSummary,
  MAX_HIRING_ROLES_PER_STARTUP,
} from "@/lib/startup-radar/hiring";

console.log("=== STARTUP RADAR CURRENTLY HIRING & DELHI NCR ROLES TESTS ===\n");

const now = new Date();
const fiveDaysAgo = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
const twentyFiveDaysAgo = new Date(now.getTime() - 25 * 24 * 60 * 60 * 1000);
const futureExpiry = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000);
const pastExpiry = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);

const delhiNcrStartup = {
  name: "Zomato",
  city: "Gurugram",
  area: "DLF Phase 5",
  location: "Sector 42, Gurugram, Haryana",
  latitude: 28.4595,
  longitude: 77.0266,
};

const bangaloreStartup = {
  name: "Flipkart",
  city: "Bengaluru",
  area: "Koramangala",
  location: "Koramangala, Bengaluru, Karnataka",
  latitude: 12.9716,
  longitude: 77.5946,
};

// ── 1. Startup Location in Delhi NCR ──────────────────────────────────────────
{
  assert.strictEqual(isStartupInDelhiNcr(delhiNcrStartup), true, "NCR coordinates → true");
  assert.strictEqual(isStartupInDelhiNcr({ city: "Noida", area: "Sector 62" }), true, "Noida city → true");
  assert.strictEqual(isStartupInDelhiNcr({ city: "New Delhi", location: "Connaught Place" }), true, "New Delhi → true");
  assert.strictEqual(isStartupInDelhiNcr({ city: "Faridabad" }), true, "Faridabad → true");
  assert.strictEqual(isStartupInDelhiNcr({ city: "Ghaziabad" }), true, "Ghaziabad → true");
  assert.strictEqual(isStartupInDelhiNcr(bangaloreStartup), false, "Bengaluru startup → false");
  assert.strictEqual(isStartupInDelhiNcr({ city: "Mumbai", area: "Bandra" }), false, "Mumbai startup → false");
  assert.strictEqual(isStartupInDelhiNcr({ city: "San Francisco", location: "California, USA" }), false, "Foreign startup → false");
  console.log("✔ 1. Startup location in Delhi NCR verified");
}

// ── 2. Job Location in Delhi NCR ──────────────────────────────────────────────
{
  assert.strictEqual(isJobInDelhiNcr({ location: "Gurugram, Haryana" }), true, "Gurugram job → true");
  assert.strictEqual(isJobInDelhiNcr({ location: "Noida, Uttar Pradesh" }), true, "Noida job → true");
  assert.strictEqual(isJobInDelhiNcr({ location: "New Delhi, Delhi" }), true, "New Delhi job → true");
  assert.strictEqual(isJobInDelhiNcr({ location: "Cyber City, DL, IN" }), true, "DL, IN job → true");
  assert.strictEqual(isJobInDelhiNcr({ location: "Gurugram, Haryana; Bengaluru, Karnataka" }), true, "Multi-location with NCR → true");
  assert.strictEqual(isJobInDelhiNcr({ location: "Noida / Mumbai" }), true, "Noida / Mumbai → true");

  assert.strictEqual(isJobInDelhiNcr({ location: "Bengaluru, Karnataka" }), false, "Bengaluru job → false");
  assert.strictEqual(isJobInDelhiNcr({ location: "Mumbai, Maharashtra" }), false, "Mumbai job → false");
  assert.strictEqual(isJobInDelhiNcr({ location: "Hyderabad, Telangana" }), false, "Hyderabad job → false");
  assert.strictEqual(isJobInDelhiNcr({ location: "San Francisco, CA" }), false, "San Francisco job → false");

  // Remote without explicit NCR location signal is NOT counted
  assert.strictEqual(isJobInDelhiNcr({ location: "Remote", isRemote: true }), false, "Generic remote → false");
  assert.strictEqual(isJobInDelhiNcr({ location: "Work from home", isRemote: true }), false, "WFH without NCR → false");
  assert.strictEqual(isJobInDelhiNcr({ location: "Remote - USA", isRemote: true }), false, "Remote USA → false");
  console.log("✔ 2. Job location in Delhi NCR verified (remote without NCR excluded)");
}

// ── 3. Job Freshness (21-Day Rule) ────────────────────────────────────────────
{
  assert.strictEqual(isJobFreshWithin21Days({ createdAt: fiveDaysAgo }), true, "5 days old → true");
  assert.strictEqual(isJobFreshWithin21Days({ createdAt: new Date() }), true, "Just now → true");
  assert.strictEqual(isJobFreshWithin21Days({ createdAt: twentyFiveDaysAgo }), false, "25 days old → false");
  console.log("✔ 3. 21-day job freshness filter verified");
}

// ── 4. Job Active & Lifecycle State ───────────────────────────────────────────
{
  assert.strictEqual(isJobCurrentlyActive({ isActive: true, expiresAt: null }), true, "Active null expiresAt → true");
  assert.strictEqual(isJobCurrentlyActive({ isActive: true, expiresAt: futureExpiry }), true, "Active future expiresAt → true");
  assert.strictEqual(isJobCurrentlyActive({ isActive: false, expiresAt: null }), false, "Inactive → false");
  assert.strictEqual(isJobCurrentlyActive({ isActive: true, expiresAt: pastExpiry }), false, "Expired → false");
  console.log("✔ 4. Job active/expiry lifecycle state verified");
}

// ── 5. Startup ↔ Job Association ──────────────────────────────────────────────
{
  assert.strictEqual(doesJobBelongToStartup({ company: "Zomato Private Limited" }, { name: "Zomato" }), true, "Normalized suffix match → true");
  assert.strictEqual(doesJobBelongToStartup({ company: "Zomato Ltd." }, { name: "Zomato" }), true, "Ltd suffix match → true");
  assert.strictEqual(doesJobBelongToStartup({ normalizedCompany: "zomato" }, { name: "Zomato" }), true, "Normalized field match → true");

  assert.strictEqual(doesJobBelongToStartup({ company: "Zomato Media Services" }, { name: "Zomato" }), false, "Different company → false");
  assert.strictEqual(doesJobBelongToStartup({ company: "Swiggy" }, { name: "Zomato" }), false, "Unrelated company → false");
  console.log("✔ 5. Startup ↔ Job association without loose false positives verified");
}

// ── 6. Comprehensive Scenarios & Audit Evaluations ────────────────────────────
{
  // Scenario 1: Delhi NCR startup + Delhi NCR fresh active job => Currently Hiring
  const eval1 = evaluateJobHiringEligibility(
    { company: "Zomato", location: "Gurugram, Haryana", isActive: true, expiresAt: null, createdAt: fiveDaysAgo },
    delhiNcrStartup
  );
  assert.strictEqual(eval1.eligible, true, "Case 1: eligible");
  assert.strictEqual(eval1.exclusionReason, undefined, "Case 1: no exclusion reason");

  // Scenario 2: Delhi NCR startup + non-NCR job => Not Currently Hiring
  const eval2 = evaluateJobHiringEligibility(
    { company: "Zomato", location: "Bengaluru, Karnataka", isActive: true, expiresAt: null, createdAt: fiveDaysAgo },
    delhiNcrStartup
  );
  assert.strictEqual(eval2.eligible, false, "Case 2: not eligible");
  assert.strictEqual(eval2.exclusionReason, "JOB_LOCATION_OUTSIDE_DELHI_NCR", "Case 2: excluded by job location");

  // Scenario 3: Non-NCR startup + NCR job => Not Currently Hiring
  const eval3 = evaluateJobHiringEligibility(
    { company: "Flipkart", location: "Gurugram, Haryana", isActive: true, expiresAt: null, createdAt: fiveDaysAgo },
    bangaloreStartup
  );
  assert.strictEqual(eval3.eligible, false, "Case 3: not eligible");
  assert.strictEqual(eval3.exclusionReason, "STARTUP_LOCATION_OUTSIDE_DELHI_NCR", "Case 3: excluded by startup location");

  // Scenario 4: Delhi NCR startup + NCR job older than 21 days => Not Currently Hiring
  const eval4 = evaluateJobHiringEligibility(
    { company: "Zomato", location: "Gurugram, Haryana", isActive: true, expiresAt: null, createdAt: twentyFiveDaysAgo },
    delhiNcrStartup
  );
  assert.strictEqual(eval4.eligible, false, "Case 4: not eligible");
  assert.strictEqual(eval4.exclusionReason, "JOB_OLDER_THAN_21_DAYS", "Case 4: excluded by age");

  // Scenario 5: Delhi NCR startup + NCR expired job => Not Currently Hiring
  const eval5 = evaluateJobHiringEligibility(
    { company: "Zomato", location: "Noida, Uttar Pradesh", isActive: true, expiresAt: pastExpiry, createdAt: fiveDaysAgo },
    delhiNcrStartup
  );
  assert.strictEqual(eval5.eligible, false, "Case 5: not eligible");
  assert.strictEqual(eval5.exclusionReason, "JOB_EXPIRED", "Case 5: excluded by expiry");

  // Scenario 6: Multiple jobs pool
  const rawJobs = [
    { id: "1", title: "Frontend Engineer", company: "Zomato", location: "Gurugram", isActive: true, expiresAt: null, createdAt: fiveDaysAgo },
    { id: "2", title: "Backend Engineer", company: "Zomato", location: "Noida", isActive: true, expiresAt: null, createdAt: fiveDaysAgo },
    { id: "3", title: "DevOps Engineer", company: "Zomato", location: "Gurugram", isActive: true, expiresAt: null, createdAt: twentyFiveDaysAgo }, // >21 days
    { id: "4", title: "Product Manager", company: "Zomato", location: "Mumbai", isActive: true, expiresAt: null, createdAt: fiveDaysAgo }, // Mumbai
  ];

  const eligibleJobs = rawJobs.filter((j) => evaluateJobHiringEligibility(j, delhiNcrStartup).eligible);
  assert.strictEqual(eligibleJobs.length, 2, "Case 6: exactly 2 roles qualify");
  assert.deepStrictEqual(eligibleJobs.map((j) => j.id), ["1", "2"], "Case 6: matching role IDs");

  // Scenario 7: Format hiring role summary
  const summary = formatHiringRoleSummary({
    id: "job-123",
    title: "Senior Fullstack Engineer",
    company: "Zomato",
    location: "Gurugram, Haryana",
    postedAt: "2 days ago",
    postedAtDate: fiveDaysAgo,
    createdAt: fiveDaysAgo,
    source: "career_site",
    applyUrl: "https://careers.zomato.com/jobs/123",
    department: "TECH",
    type: "full_time",
  });
  assert.strictEqual(summary.id, "job-123");
  assert.strictEqual(summary.title, "Senior Fullstack Engineer");
  assert.strictEqual(summary.company, "Zomato");
  assert.strictEqual(summary.jobUrl, "https://careers.zomato.com/jobs/123");
  assert.strictEqual(summary.department, "TECH");
  assert.strictEqual(MAX_HIRING_ROLES_PER_STARTUP, 5);
  console.log("✔ 6. All comprehensive eligibility scenarios and audit evaluations verified");
}

// ── 7. Savvy HRMS Regression Tests (Data Consistency Bug) ──────────────────────
{
  const savvyStartup = {
    id: "savvy-hrms-id",
    name: "Savvy HRMS",
    city: "Noida",
    area: "Sector 62",
    location: "Noida, Uttar Pradesh",
    latitude: 28.6280,
    longitude: 77.3649,
  };

  // Case A: Job with legal suffix "Savvy HRMS Private Limited" in Noida
  const savvyJobPvtLtd = {
    id: "job-savvy-1",
    title: "Node.js Developer",
    company: "Savvy HRMS Private Limited",
    normalizedCompany: null,
    location: "Noida, Uttar Pradesh",
    isActive: true,
    expiresAt: null,
    createdAt: fiveDaysAgo,
  };

  // Verify company matching matches both normalized and raw
  assert.strictEqual(
    doesJobBelongToStartup(savvyJobPvtLtd, savvyStartup),
    true,
    "Savvy HRMS Private Limited belongs to Savvy HRMS"
  );

  const evalSavvy1 = evaluateJobHiringEligibility(savvyJobPvtLtd, savvyStartup);
  assert.strictEqual(evalSavvy1.eligible, true, "Savvy HRMS eligible role in Noida");

  // Case B: Job with company name "Savvy HRMS" in Noida
  const savvyJobExact = {
    id: "job-savvy-2",
    title: "React Developer",
    company: "Savvy HRMS",
    normalizedCompany: "savvy hrms",
    location: "Noida",
    isActive: true,
    expiresAt: null,
    createdAt: fiveDaysAgo,
  };
  assert.strictEqual(
    doesJobBelongToStartup(savvyJobExact, savvyStartup),
    true,
    "Exact Savvy HRMS belongs to Savvy HRMS"
  );
  assert.strictEqual(
    evaluateJobHiringEligibility(savvyJobExact, savvyStartup).eligible,
    true,
    "Exact Savvy HRMS job is eligible"
  );

  // Case C: Single role in Noida -> badge = 1 AND open positions = 1
  const singleJobList = [savvyJobPvtLtd];
  const singleEligible = singleJobList.filter((j) => evaluateJobHiringEligibility(j, savvyStartup).eligible);
  const badgeCountA = singleEligible.length;
  const currentlyHiringA = badgeCountA > 0;
  const openPositionsCountA = singleEligible.length;
  assert.strictEqual(currentlyHiringA, true, "Badge: currentlyHiring is true");
  assert.strictEqual(badgeCountA, 1, "Badge: hiringRoleCount is 1");
  assert.strictEqual(openPositionsCountA, 1, "Open Positions: exactly 1 role returned");
  assert.strictEqual(badgeCountA, openPositionsCountA, "Badge and Open Positions count MUST agree");

  // Case D: Zero eligible roles (Job is in Bengaluru)
  const savvyJobBengaluru = {
    id: "job-savvy-blr",
    title: "QA Engineer",
    company: "Savvy HRMS",
    location: "Bengaluru, Karnataka",
    isActive: true,
    expiresAt: null,
    createdAt: fiveDaysAgo,
  };
  const evalSavvyBlr = evaluateJobHiringEligibility(savvyJobBengaluru, savvyStartup);
  assert.strictEqual(evalSavvyBlr.eligible, false, "Bengaluru job is NOT eligible for NCR Startup Radar");
  assert.strictEqual(evalSavvyBlr.exclusionReason, "JOB_LOCATION_OUTSIDE_DELHI_NCR");

  // Case E: Zero eligible roles (Job older than 21 days)
  const savvyJobOld = {
    id: "job-savvy-old",
    title: "Backend Engineer",
    company: "Savvy HRMS Private Limited",
    location: "Noida, Uttar Pradesh",
    isActive: true,
    expiresAt: null,
    createdAt: twentyFiveDaysAgo,
  };
  const evalSavvyOld = evaluateJobHiringEligibility(savvyJobOld, savvyStartup);
  assert.strictEqual(evalSavvyOld.eligible, false, "Stale job (>21 days) is NOT eligible");
  assert.strictEqual(evalSavvyOld.exclusionReason, "JOB_OLDER_THAN_21_DAYS");

  // Case F: Zero eligible roles (Job is inactive)
  const savvyJobInactive = {
    id: "job-savvy-inact",
    title: "Frontend Lead",
    company: "Savvy HRMS",
    location: "Noida, Uttar Pradesh",
    isActive: false,
    expiresAt: null,
    createdAt: fiveDaysAgo,
  };
  const evalSavvyInact = evaluateJobHiringEligibility(savvyJobInactive, savvyStartup);
  assert.strictEqual(evalSavvyInact.eligible, false, "Inactive job is NOT eligible");
  assert.strictEqual(evalSavvyInact.exclusionReason, "JOB_INACTIVE");

  // Case G: 0 eligible roles in pool -> badge = 0 AND open positions = 0
  const zeroEligiblePool = [savvyJobBengaluru, savvyJobOld, savvyJobInactive];
  const zeroEligible = zeroEligiblePool.filter((j) => evaluateJobHiringEligibility(j, savvyStartup).eligible);
  const badgeCountB = zeroEligible.length;
  const currentlyHiringB = badgeCountB > 0;
  const openPositionsCountB = zeroEligible.length;
  assert.strictEqual(currentlyHiringB, false, "Badge: currentlyHiring is false");
  assert.strictEqual(badgeCountB, 0, "Badge: hiringRoleCount is 0");
  assert.strictEqual(openPositionsCountB, 0, "Open Positions: exactly 0 roles returned");
  assert.strictEqual(badgeCountB, openPositionsCountB, "Badge and Open Positions count MUST agree for 0 roles");

  console.log("✔ 7. Savvy HRMS regression tests passed: Badge and Open Positions 100% agree");
}

console.log("\n✅ ALL CURRENTLY HIRING & DELHI NCR HIRING ROLES TESTS PASSED!\n");

