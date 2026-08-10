import assert from "assert";
import { normalizeEmploymentType } from "../lib/utils/normalizeEmploymentType";
import { normalizeExperienceLevel } from "../lib/utils/normalizeExperienceLevel";
import { determineRemoteType } from "../lib/utils/parseLocation";

console.log("\n============================================================");
console.log("=== RUNNING CANONICAL NORMALIZATION UNIT TESTS ===");
console.log("============================================================\n");

// 1. Employment Type Normalization Tests
console.log("1. Testing Employment Type Normalization...");

assert.strictEqual(normalizeEmploymentType("Full Time"), "full-time");
assert.strictEqual(normalizeEmploymentType("Full-time"), "full-time");
assert.strictEqual(normalizeEmploymentType("fulltime"), "full-time");
assert.strictEqual(normalizeEmploymentType("full_time"), "full-time");
assert.strictEqual(normalizeEmploymentType("Permanent"), "full-time");
assert.strictEqual(normalizeEmploymentType("Permanent Position"), "full-time");
assert.strictEqual(normalizeEmploymentType("Regular"), "full-time");
assert.strictEqual(normalizeEmploymentType("Full-time (Regular)"), "full-time");
assert.strictEqual(normalizeEmploymentType("FT"), "full-time");
assert.strictEqual(normalizeEmploymentType("perm"), "full-time");

assert.strictEqual(normalizeEmploymentType("Part Time"), "part-time");
assert.strictEqual(normalizeEmploymentType("Part-time"), "part-time");
assert.strictEqual(normalizeEmploymentType("PT"), "part-time");

assert.strictEqual(normalizeEmploymentType("Internship"), "internship");
assert.strictEqual(normalizeEmploymentType("Intern"), "internship");
assert.strictEqual(normalizeEmploymentType("Trainee"), "internship");
assert.strictEqual(normalizeEmploymentType("Apprentice"), "internship");

assert.strictEqual(normalizeEmploymentType("Contract"), "contract");
assert.strictEqual(normalizeEmploymentType("Contractor"), "contract");
assert.strictEqual(normalizeEmploymentType("Temporary"), "contract");

assert.strictEqual(normalizeEmploymentType("Freelance"), "freelance");
assert.strictEqual(normalizeEmploymentType("Freelancer"), "freelance");

// Unknown/unrecognized values must return undefined
assert.strictEqual(normalizeEmploymentType("Unknown"), undefined);
assert.strictEqual(normalizeEmploymentType("N/A"), undefined);
assert.strictEqual(normalizeEmploymentType(""), undefined);
assert.strictEqual(normalizeEmploymentType(null), undefined);

console.log("✅ TEST 1 PASSED: Employment types correctly mapped to canonical representations.\n");


// 2. Experience Level Normalization Tests
console.log("2. Testing Experience Level Normalization...");

assert.strictEqual(normalizeExperienceLevel("Fresher"), "entry");
assert.strictEqual(normalizeExperienceLevel("Entry Level"), "entry");
assert.strictEqual(normalizeExperienceLevel("Junior"), "entry");
assert.strictEqual(normalizeExperienceLevel("Jr."), "entry");
assert.strictEqual(normalizeExperienceLevel("Trainee"), "entry");
assert.strictEqual(normalizeExperienceLevel("Graduate"), "entry");
assert.strictEqual(normalizeExperienceLevel("0-2 years"), "entry");
assert.strictEqual(normalizeExperienceLevel("0-1 yrs"), "entry");
assert.strictEqual(normalizeExperienceLevel(null, "Software Engineer - SDE 1"), "entry");
assert.strictEqual(normalizeExperienceLevel(null, "Associate Software Developer"), "entry");

assert.strictEqual(normalizeExperienceLevel("Mid Level"), "mid");
assert.strictEqual(normalizeExperienceLevel("Intermediate"), "mid");
assert.strictEqual(normalizeExperienceLevel(null, "SDE 2"), "mid");

assert.strictEqual(normalizeExperienceLevel("Senior"), "senior");
assert.strictEqual(normalizeExperienceLevel("Sr."), "senior");
assert.strictEqual(normalizeExperienceLevel(null, "Senior Backend Engineer"), "senior");

assert.strictEqual(normalizeExperienceLevel("Lead"), "lead");
assert.strictEqual(normalizeExperienceLevel("Principal"), "lead");
assert.strictEqual(normalizeExperienceLevel("Staff"), "lead");
assert.strictEqual(normalizeExperienceLevel(null, "Principal Solutions Architect"), "lead");

assert.strictEqual(normalizeExperienceLevel("Executive"), "executive");
assert.strictEqual(normalizeExperienceLevel(null, "VP of Engineering"), "executive");

// Unknown values must return undefined
assert.strictEqual(normalizeExperienceLevel("Custom Level"), undefined);
assert.strictEqual(normalizeExperienceLevel(null, "Software Engineer"), undefined);

console.log("✅ TEST 2 PASSED: Experience levels correctly mapped to canonical levels.\n");


// 3. Work Mode / Remote Normalization Tests
console.log("3. Testing Work Mode / Remote Normalization...");

assert.strictEqual(determineRemoteType("Remote"), "remote");
assert.strictEqual(determineRemoteType("WFH"), "remote");
assert.strictEqual(determineRemoteType("Work From Home"), "remote");
assert.strictEqual(determineRemoteType("Remote - India"), "remote");
assert.strictEqual(determineRemoteType("Flexible / WFH"), "remote");

assert.strictEqual(determineRemoteType("Hybrid"), "hybrid");
assert.strictEqual(determineRemoteType("Remote / Hybrid"), "hybrid");
assert.strictEqual(determineRemoteType("Hybrid - WFH"), "hybrid");

assert.strictEqual(determineRemoteType("Onsite"), "onsite");
assert.strictEqual(determineRemoteType("In-Office"), "onsite");
assert.strictEqual(determineRemoteType("Bengaluru, India"), "onsite");

console.log("✅ TEST 3 PASSED: Remote & work modes correctly classified.\n");

console.log("============================================================");
console.log("=== ALL CANONICAL NORMALIZATION TESTS PASSED SUCCESSFULLY ===");
console.log("============================================================\n");
