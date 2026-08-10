import assert from "node:assert";
import {
  normalizeJobUrl,
  isHomepageOrGenericUrl,
  isValidJobUrl,
  detectJobSource,
  validateJobSourceIntegrity,
} from "../src/lib/job-url-integrity";

console.log("=================================================");
console.log(" RUNNING GOHYRED JOB URL INTEGRITY TEST SUITE    ");
console.log("=================================================\n");

// Test Case 1
const raw1 = "https://www.linkedin.com/jobs/view/123456789/?utm_source=google&refId=abc12345&trackingId=xyz98765";
const cleaned1 = normalizeJobUrl("linkedin", raw1);
assert.strictEqual(cleaned1, "https://www.linkedin.com/jobs/view/123456789");
console.log("  ✅ 1. normalizeJobUrl removes tracking query params");

// Test Case 2
const indeedRaw = "https://www.indeed.com/viewjob?jk=abcdef123456&utm_campaign=jobfeed";
const cleanedIndeed = normalizeJobUrl("indeed", indeedRaw) || "";
assert.ok(cleanedIndeed.includes("jk=abcdef123456"));
assert.ok(!cleanedIndeed.includes("utm_campaign="));

const customRaw = "https://portal.example.com/job/detail?id=998877&tracking=1";
const cleanedCustom = normalizeJobUrl("aggregator", customRaw) || "";
assert.ok(cleanedCustom.includes("id=998877"));
assert.ok(!cleanedCustom.includes("tracking="));
console.log("  ✅ 2. normalizeJobUrl preserves job ID params (jk=, id=)");

// Test Case 3
assert.strictEqual(isHomepageOrGenericUrl("https://www.linkedin.com"), true);
assert.strictEqual(isHomepageOrGenericUrl("https://www.linkedin.com/"), true);
assert.strictEqual(isHomepageOrGenericUrl("https://www.linkedin.com/jobs"), true);
assert.strictEqual(isHomepageOrGenericUrl("https://wellfound.com"), true);
assert.strictEqual(isHomepageOrGenericUrl("https://in.indeed.com"), true);
assert.strictEqual(isHomepageOrGenericUrl("https://internshala.com"), true);
assert.strictEqual(isHomepageOrGenericUrl("https://www.naukri.com"), true);
assert.strictEqual(isHomepageOrGenericUrl("https://www.foundit.in"), true);
console.log("  ✅ 3. isHomepageOrGenericUrl detects root portal homepages");

// Test Case 4
assert.strictEqual(isHomepageOrGenericUrl("https://www.linkedin.com/jobs/view/123456789/"), false);
assert.strictEqual(isHomepageOrGenericUrl("https://wellfound.com/jobs/123456"), false);
assert.strictEqual(isHomepageOrGenericUrl("https://www.indeed.com/viewjob?jk=abcdef"), false);
assert.strictEqual(isHomepageOrGenericUrl("https://internshala.com/job/detail/123456"), false);
console.log("  ✅ 4. isHomepageOrGenericUrl returns false for exact job URLs");

// Test Case 5
assert.strictEqual(isValidJobUrl("javascript:void(0)"), false);
assert.strictEqual(isValidJobUrl("/jobs/view/123"), false);
assert.strictEqual(isValidJobUrl("http:///no-host"), false);
assert.strictEqual(isValidJobUrl("https://www.linkedin.com"), false);
assert.strictEqual(isValidJobUrl("https://www.linkedin.com/jobs/view/123456"), true);
console.log("  ✅ 5. isValidJobUrl rejects javascript, relative, homepage URLs and accepts exact URLs");

// Test Cases 6-11
assert.strictEqual(detectJobSource("https://www.linkedin.com/jobs/view/999"), "linkedin");
console.log("  ✅ 6. detectJobSource maps linkedin");
assert.strictEqual(detectJobSource("https://wellfound.com/jobs/888"), "wellfound");
console.log("  ✅ 7. detectJobSource maps wellfound");
assert.strictEqual(detectJobSource("https://in.indeed.com/viewjob?jk=777"), "indeed");
console.log("  ✅ 8. detectJobSource maps indeed");
assert.strictEqual(detectJobSource("https://internshala.com/job/detail/666"), "internshala");
console.log("  ✅ 9. detectJobSource maps internshala");
assert.strictEqual(detectJobSource("https://www.naukri.com/job-listings-555"), "naukri");
console.log("  ✅ 10. detectJobSource maps naukri");
assert.strictEqual(detectJobSource("https://www.foundit.in/job/444"), "foundit");
console.log("  ✅ 11. detectJobSource maps foundit");

// Test Case 12
assert.strictEqual(detectJobSource("https://boards.greenhouse.io/stripe/jobs/111"), "careers");
assert.strictEqual(detectJobSource("https://jobs.lever.co/airbnb/222"), "careers");
assert.strictEqual(detectJobSource("https://myworkdayjobs.com/company/job/333"), "careers");
assert.strictEqual(detectJobSource("https://jobs.ashbyhq.com/figma/444"), "careers");
assert.strictEqual(detectJobSource("https://acme.com/careers/engineer-123"), "careers");
console.log("  ✅ 12. detectJobSource maps ATS (Greenhouse/Lever/Workday/Ashby/Direct) to careers");

// Test Case 13
const resMismatch = validateJobSourceIntegrity("careers", "https://www.linkedin.com/jobs/view/123456");
assert.strictEqual(resMismatch.isValid, false);
assert.strictEqual(resMismatch.correctedSource, "linkedin");
console.log("  ✅ 13. validateJobSourceIntegrity rejects source='careers' with LinkedIn portal URL");

// Test Case 14
const resGreenhouse = validateJobSourceIntegrity("careers", "https://boards.greenhouse.io/stripe/jobs/123456");
assert.strictEqual(resGreenhouse.isValid, true);
assert.strictEqual(resGreenhouse.correctedSource, "careers");

const resCompany = validateJobSourceIntegrity("careers", "https://acme.com/careers/engineer-123");
assert.strictEqual(resCompany.isValid, true);
assert.strictEqual(resCompany.correctedSource, "careers");
console.log("  ✅ 14. validateJobSourceIntegrity accepts source='careers' with Greenhouse ATS URL");

console.log("\n-------------------------------------------------");
console.log(" ALL 14 TEST CASES PASSED SUCCESSFULLY!");
console.log("=================================================");
