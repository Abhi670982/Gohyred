import {
  normalizeJobUrl,
  isHomepageOrGenericUrl,
  isValidJobUrl,
  detectJobSource,
  validateJobSourceIntegrity,
} from "../src/lib/job-url-integrity";

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  if (condition) {
    console.log(`  ✅ PASS: ${testName}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${testName} ${detail ? `(${detail})` : ""}`);
    failed++;
  }
}

console.log("=================================================");
console.log(" RUNNING GOHYRED JOB URL INTEGRITY TEST SUITE    ");
console.log("=================================================\n");

// 1. normalizeJobUrl query params
const raw1 = "https://www.linkedin.com/jobs/view/123456789/?utm_source=google&refId=abc12345&trackingId=xyz98765";
const clean1 = normalizeJobUrl("linkedin", raw1);
assert(
  clean1 === "https://www.linkedin.com/jobs/view/123456789",
  "1. normalizeJobUrl removes tracking query params",
  `Got: ${clean1}`
);

// 2. preserve job id params
const indeedRaw = "https://www.indeed.com/viewjob?jk=abcdef123456&utm_campaign=jobfeed";
const cleanedIndeed = normalizeJobUrl("indeed", indeedRaw) || "";
assert(
  cleanedIndeed.includes("jk=abcdef123456") && !cleanedIndeed.includes("utm_campaign="),
  "2. normalizeJobUrl preserves job ID params (jk=, id=)",
  `Got: ${cleanedIndeed}`
);

// 3. detect homepage URLs
const isHome1 = isHomepageOrGenericUrl("https://www.linkedin.com");
const isHome2 = isHomepageOrGenericUrl("https://wellfound.com/");
const isHome3 = isHomepageOrGenericUrl("https://in.indeed.com");
const isHome4 = isHomepageOrGenericUrl("https://internshala.com");
assert(
  isHome1 && isHome2 && isHome3 && isHome4,
  "3. isHomepageOrGenericUrl detects root portal homepages",
  `Results: linkedin=${isHome1}, wellfound=${isHome2}, indeed=${isHome3}, internshala=${isHome4}`
);

// 4. non-homepage exact URLs
const isHomeExact1 = isHomepageOrGenericUrl("https://www.linkedin.com/jobs/view/123456789/");
const isHomeExact2 = isHomepageOrGenericUrl("https://wellfound.com/jobs/123456");
assert(
  !isHomeExact1 && !isHomeExact2,
  "4. isHomepageOrGenericUrl returns false for exact job URLs",
  `Results: linkedin=${isHomeExact1}, wellfound=${isHomeExact2}`
);

// 5. isValidJobUrl validation
const valid1 = isValidJobUrl("javascript:void(0)");
const valid2 = isValidJobUrl("/jobs/view/123");
const valid3 = isValidJobUrl("https://www.linkedin.com");
const valid4 = isValidJobUrl("https://www.linkedin.com/jobs/view/123456");
assert(
  !valid1 && !valid2 && !valid3 && valid4,
  "5. isValidJobUrl rejects javascript, relative, homepage URLs and accepts exact URLs",
  `Results: js=${valid1}, rel=${valid2}, home=${valid3}, exact=${valid4}`
);

// 6 - 11. detectJobSource portal mappings
assert(detectJobSource("https://www.linkedin.com/jobs/view/999") === "linkedin", "6. detectJobSource maps linkedin");
assert(detectJobSource("https://wellfound.com/jobs/888") === "wellfound", "7. detectJobSource maps wellfound");
assert(detectJobSource("https://in.indeed.com/viewjob?jk=777") === "indeed", "8. detectJobSource maps indeed");
assert(detectJobSource("https://internshala.com/job/detail/666") === "internshala", "9. detectJobSource maps internshala");
assert(detectJobSource("https://www.naukri.com/job-listings-555") === "naukri", "10. detectJobSource maps naukri");
assert(detectJobSource("https://www.foundit.in/job/444") === "foundit", "11. detectJobSource maps foundit");

// 12. detectJobSource careers ATS mappings
const gh = detectJobSource("https://boards.greenhouse.io/stripe/jobs/111");
const lever = detectJobSource("https://jobs.lever.co/airbnb/222");
const workday = detectJobSource("https://myworkdayjobs.com/company/job/333");
const ashby = detectJobSource("https://jobs.ashbyhq.com/figma/444");
const direct = detectJobSource("https://acme.com/careers/engineer-123");
assert(
  gh === "careers" && lever === "careers" && workday === "careers" && ashby === "careers" && direct === "careers",
  "12. detectJobSource maps ATS (Greenhouse/Lever/Workday/Ashby/Direct) to careers",
  `Results: gh=${gh}, lever=${lever}, workday=${workday}, ashby=${ashby}, direct=${direct}`
);

// 13. validateJobSourceIntegrity mismatch rejection
const mismatch = validateJobSourceIntegrity("careers", "https://www.linkedin.com/jobs/view/123456");
assert(
  !mismatch.isValid && mismatch.correctedSource === "linkedin",
  "13. validateJobSourceIntegrity rejects source='careers' with LinkedIn portal URL",
  `isValid=${mismatch.isValid}, corrected=${mismatch.correctedSource}`
);

// 14. validateJobSourceIntegrity career URL pass
const matchCareers = validateJobSourceIntegrity("careers", "https://boards.greenhouse.io/stripe/jobs/123456");
assert(
  matchCareers.isValid && matchCareers.correctedSource === "careers",
  "14. validateJobSourceIntegrity accepts source='careers' with Greenhouse ATS URL",
  `isValid=${matchCareers.isValid}, corrected=${matchCareers.correctedSource}`
);

console.log("\n-------------------------------------------------");
console.log(` SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log("=================================================");

if (failed > 0) {
  process.exit(1);
}
