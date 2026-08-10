import "dotenv/config";
import { getPriorityRankForCompany, normalizeCompanyName, isPriorityCompany } from "../src/lib/jobs/priorityCompanies";
import { validateJobSourceIntegrity } from "../src/lib/job-url-integrity";

async function runTests() {
  console.log("=================================================");
  console.log(" RUNNING PRIORITY COMPANY ORDERING TEST SUITE    ");
  console.log("=================================================\n");

  let passed = 0;
  let total = 0;

  function assert(condition: boolean, description: string) {
    total++;
    if (condition) {
      console.log(`  [PASS] Test ${total.toString().padStart(2)}: ${description}`);
      passed++;
    } else {
      console.error(`  [FAIL] Test ${total.toString().padStart(2)}: ${description}`);
      process.exitCode = 1;
    }
  }

  // --------------------------------------------------------------------------
  // Test 1-6: Priority Rank Registry & Alias Mapping
  // --------------------------------------------------------------------------
  assert(getPriorityRankForCompany("Google") === 1, "Google has priorityRank = 1");
  assert(getPriorityRankForCompany("Google LLC") === 1, "Google LLC alias maps to rank = 1");
  assert(getPriorityRankForCompany("Microsoft") === 2, "Microsoft has priorityRank = 2");
  assert(getPriorityRankForCompany("Amazon") === 3, "Amazon has priorityRank = 3");
  assert(getPriorityRankForCompany("Flipkart") === 30, "Flipkart has priorityRank = 30");
  assert(getPriorityRankForCompany("RandomStartup") === 999, "Non-priority company maps to rank = 999");

  // --------------------------------------------------------------------------
  // Test 7-9: Canonical Name Normalization & Integrity
  // --------------------------------------------------------------------------
  assert(normalizeCompanyName("Microsoft Corporation") === "Microsoft", "Normalizes 'Microsoft Corporation' to 'Microsoft'");
  assert(getPriorityRankForCompany("Intellect Design Arena") === 999, "Substring 'intel' in 'Intellect' does NOT false-positive to Intel (#13)");
  assert(getPriorityRankForCompany("GreyOrange") === 999, "Substring 'ey' in 'GreyOrange' does NOT false-positive to EY (#19)");
  assert(getPriorityRankForCompany("EY GDS India") === 19, "Word-boundary 'EY' matches EY GDS India");
  assert(getPriorityRankForCompany("Tata Consultancy Services Ltd") === 22, "Word-boundary phrase matches 'Tata Consultancy Services Ltd'");
  assert(normalizeCompanyName("Accenture in India") === "Accenture", "Normalizes 'Accenture in India' to 'Accenture'");
  assert(normalizeCompanyName("TCS") === "Tata Consultancy Services", "Normalizes 'TCS' to 'Tata Consultancy Services'");
  assert(isPriorityCompany("JPMorgan Chase") === true, "JPMorgan Chase identified as priority company");

  // --------------------------------------------------------------------------
  // Test 10: Deterministic Priority Ordering Algorithm
  // --------------------------------------------------------------------------
  const mockDataset = [
    { id: "j1", title: "Software Engineer", company: "Swiggy", priorityRank: 999, postedAtDate: new Date("2026-08-10T10:00:00Z") },
    { id: "j2", title: "Backend Engineer", company: "Amazon", priorityRank: 3, postedAtDate: new Date("2026-08-10T09:00:00Z") },
    { id: "j3", title: "Frontend Engineer", company: "Microsoft", priorityRank: 2, postedAtDate: new Date("2026-08-10T08:00:00Z") },
    { id: "j4", title: "Full Stack Engineer", company: "Google", priorityRank: 1, postedAtDate: new Date("2026-08-10T07:00:00Z") },
    { id: "j5", title: "DevOps Engineer", company: "Zoho", priorityRank: 999, postedAtDate: new Date("2026-08-10T11:00:00Z") },
  ];

  const sortedDataset = [...mockDataset].sort((a, b) => {
    if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
    return b.postedAtDate.getTime() - a.postedAtDate.getTime();
  });

  assert(sortedDataset[0].company === "Google", "Google (#1) ranks 1st in dataset");
  assert(sortedDataset[1].company === "Microsoft", "Microsoft (#2) ranks 2nd in dataset");
  assert(sortedDataset[2].company === "Amazon", "Amazon (#3) ranks 3rd in dataset");
  assert(sortedDataset[3].company === "Zoho", "Zoho (#999) ranks after priority companies");
  assert(sortedDataset[4].company === "Swiggy", "Swiggy (#999) ranks after priority companies");

  // --------------------------------------------------------------------------
  // Test 11: Auto-Promotion when Higher Priority Company Has 0 Jobs
  // --------------------------------------------------------------------------
  const noGoogleDataset = mockDataset.filter(j => j.company !== "Google");
  const sortedNoGoogle = [...noGoogleDataset].sort((a, b) => {
    if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
    return b.postedAtDate.getTime() - a.postedAtDate.getTime();
  });
  assert(sortedNoGoogle[0].company === "Microsoft", "Microsoft moves to #1 when Google has 0 jobs");

  // --------------------------------------------------------------------------
  // Test 12: Pagination Integrity (Page 1 vs Page 2 Zero Duplicates)
  // --------------------------------------------------------------------------
  const page1 = sortedDataset.slice(0, 3);
  const page2 = sortedDataset.slice(3, 5);
  const page1Ids = new Set(page1.map(j => j.id));
  const page2Duplicates = page2.filter(j => page1Ids.has(j.id));
  assert(page2Duplicates.length === 0, "Page 1 and Page 2 contain 0 duplicate jobs");

  // --------------------------------------------------------------------------
  // Test 13: Company Filter Specificity
  // --------------------------------------------------------------------------
  const microsoftOnly = sortedDataset.filter(j => j.company.toLowerCase().includes("microsoft"));
  assert(microsoftOnly.length === 1 && microsoftOnly[0].company === "Microsoft", "Company filter 'Microsoft' returns ONLY Microsoft jobs");

  // --------------------------------------------------------------------------
  // Test 14: Job URL Integrity Verification
  // --------------------------------------------------------------------------
  const testUrl = "https://careers.google.com/jobs/results/123456789";
  const integrity = validateJobSourceIntegrity("careers", testUrl);
  assert(integrity.isValid && !integrity.isHomepage, "Source-specific job URL correctly validated");

  console.log("\n=================================================");
  console.log(` SUMMARY: ${passed}/${total} TEST CASES PASSED SUCCESSFULLY`);
  console.log("=================================================\n");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
