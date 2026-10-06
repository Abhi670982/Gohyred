if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/gohyred?schema=public";
}

import assert from "assert";
import { JobSourceCategory } from "@prisma/client";
import { classifySourceCategory, assertCategoryMatch } from "@/lib/source-category";
import { buildJobsCacheKey } from "@/lib/jobs-cache";
import { normalizeCrawlKey } from "@/lib/queue";
import { allowUnsafeIntegrationTest } from "./_integration-guard";

// SAFETY: this suite exercises queue key derivation against the live Redis
// instance. Explicit opt-in only so a blanket sweep cannot touch production.
if (
  !allowUnsafeIntegrationTest({
    label: "source-separation (live Redis queue key derivation)",
    reasons: [
      "derives BullMQ job keys through the live Redis-backed queue module",
      "depends on real Redis connectivity being available",
    ],
  })
) {
  process.exit(0);
}

async function runTests() {
  console.log("------------------------------------------------------------");
  console.log("Running Acceptance Tests: Phase A Source Separation & Security");
  console.log("------------------------------------------------------------");

  // Rule 1: Job Portal sources MUST ALWAYS classify as JOB_PORTAL and NEVER as COMPANY_CAREER
  const portalSources = ["linkedin", "indeed", "internshala", "wellfound", "aggregator"];
  for (const source of portalSources) {
    const classified = classifySourceCategory(source);
    assert.strictEqual(classified.category, JobSourceCategory.JOB_PORTAL, `Failed: ${source} must be JOB_PORTAL`);
    assert.notStrictEqual(classified.category, JobSourceCategory.COMPANY_CAREER, `Failed: ${source} must NOT be COMPANY_CAREER`);
    assert.strictEqual(assertCategoryMatch(JobSourceCategory.JOB_PORTAL, source), true);
    assert.strictEqual(assertCategoryMatch(JobSourceCategory.COMPANY_CAREER, source), false);
  }
  console.log("✅ Rule 1 Passed: Portal sources strictly classified as JOB_PORTAL.");

  // Rule 2: Official ATS & Company sources MUST ALWAYS classify as COMPANY_CAREER and NEVER as JOB_PORTAL
  const companySources = [
    "greenhouse",
    "lever",
    "ashby",
    "smartrecruiters",
    "workday",
    "successfactors",
    "taleo",
    "icims",
    "oracle_recruiting",
    "careers"
  ];
  for (const source of companySources) {
    const classified = classifySourceCategory(source);
    assert.strictEqual(classified.category, JobSourceCategory.COMPANY_CAREER, `Failed: ${source} must be COMPANY_CAREER`);
    assert.notStrictEqual(classified.category, JobSourceCategory.JOB_PORTAL, `Failed: ${source} must NOT be JOB_PORTAL`);
    assert.strictEqual(assertCategoryMatch(JobSourceCategory.COMPANY_CAREER, source), true);
    assert.strictEqual(assertCategoryMatch(JobSourceCategory.JOB_PORTAL, source), false);
  }
  console.log("✅ Rule 2 Passed: Company ATS sources strictly classified as COMPANY_CAREER.");

  // Rule 3: Unknown or malformed sources MUST quarantine as UNKNOWN and NOT be guessed
  const unknownSources = ["some_random_scraper", "custom_feed_99", "", null, undefined];
  for (const source of unknownSources) {
    const classified = classifySourceCategory(source as any);
    assert.strictEqual(classified.category, JobSourceCategory.UNKNOWN, `Failed: ${source} must be UNKNOWN`);
    assert.strictEqual(classified.isVerified, false);
  }
  console.log("✅ Rule 3 Passed: Unknown sources quarantined as UNKNOWN without guessing.");

  // Rule 4: Cache keys for identical queries MUST remain strictly isolated between categories
  const query = "React";
  const location = "India";
  const page = 1;

  const companyCacheKey = buildJobsCacheKey({
    version: "1",
    sourceVersion: "1",
    source: "",
    category: JobSourceCategory.COMPANY_CAREER,
    query,
    location,
    skills: "",
    remote: "",
    jobType: "",
    experience: "",
    datePosted: "",
    department: "",
    sortBy: "date",
    order: "desc",
    page,
    limit: 20
  });

  const portalCacheKey = buildJobsCacheKey({
    version: "1",
    sourceVersion: "1",
    source: "",
    category: JobSourceCategory.JOB_PORTAL,
    query,
    location,
    skills: "",
    remote: "",
    jobType: "",
    experience: "",
    datePosted: "",
    department: "",
    sortBy: "date",
    order: "desc",
    page,
    limit: 20
  });

  assert.ok(companyCacheKey.includes("company_career"), "Company cache key missing company_career category tag");
  assert.ok(portalCacheKey.includes("job_portal"), "Portal cache key missing job_portal category tag");
  assert.notStrictEqual(companyCacheKey, portalCacheKey, "Company and Portal cache keys must not be identical");
  console.log("✅ Rule 4 Passed: Category-aware Redis cache key isolation verified.");

  // Rule 5: BullMQ deterministic job keys MUST be reproducible across multiple application instances
  const params1 = {
    category: JobSourceCategory.JOB_PORTAL,
    provider: "linkedin",
    keyword: "React Developer",
    location: "India",
  };

  const params2 = {
    category: JobSourceCategory.JOB_PORTAL,
    provider: "LINKEDIN ",
    keyword: "react developer ",
    location: " india",
  };

  const key1 = normalizeCrawlKey(params1);
  const key2 = normalizeCrawlKey(params2);

  assert.strictEqual(key1, "crawl-JOB_PORTAL-LINKEDIN-react_developer-india");
  assert.strictEqual(key1, key2, "Normalized job keys across instances must match");
  console.log("✅ Rule 5 Passed: BullMQ deterministic distributed identity verified.");

  console.log("------------------------------------------------------------");
  console.log("ALL ACCEPTANCE TESTS PASSED SUCCESSFULLY! 🎉");
  console.log("------------------------------------------------------------");
}

runTests().catch((err) => {
  console.error("❌ Acceptance test failed:", err);
  process.exit(1);
});
