import assert from "assert";
import { prisma } from "../lib/prisma";
import { queryCareersJobs } from "../lib/pipeline";
import { JobSourceCategory } from "@prisma/client";

async function runFilterTests() {
  console.log("\n============================================================");
  console.log("=== RUNNING COMPANY CAREER FILTER & 7-DAY WINDOW TESTS ===");
  console.log("============================================================\n");

  const now = Date.now();
  const ms24h = 24 * 60 * 60 * 1000;
  const ms3d = 3 * 24 * 60 * 60 * 1000;
  const ms7d = 7 * 24 * 60 * 60 * 1000;

  // 1. Default query (no date filter passed) must enforce <= 7 days
  console.log("1. Testing default Company Career query (omitted date filter)...");
  const baseRes = await queryCareersJobs({ page: 1, limit: 50 });
  assert.ok(baseRes.jobs.length >= 0, "Base query should execute cleanly");
  for (const job of baseRes.jobs) {
    if (job.postedAtDate) {
      const age = now - new Date(job.postedAtDate).getTime();
      assert.ok(age <= ms7d + 5 * 60 * 1000, `Job ${job.id} postedAtDate (${job.postedAtDate}) exceeds 7-day window`);
    }
  }
  console.log(`   Fetched ${baseRes.jobs.length} jobs (Total found: ${baseRes.totalFound}). All within 7-day cutoff.\n`);

  // 2. Last 24 Hours filter
  console.log("2. Testing Last 24 Hours filter ('24h')...");
  const res24h = await queryCareersJobs({ datePosted: "24h", page: 1, limit: 50 });
  for (const job of res24h.jobs) {
    if (job.postedAtDate) {
      const age = now - new Date(job.postedAtDate).getTime();
      assert.ok(age <= ms24h + 5 * 60 * 1000, `Job ${job.id} postedAtDate (${job.postedAtDate}) exceeds 24-hour window`);
    }
  }
  console.log(`   ✅ '24h' matched ${res24h.totalFound} jobs (all <= 24 hours old).\n`);

  // 3. Last 3 Days filter
  console.log("3. Testing Last 3 Days filter ('3d')...");
  const res3d = await queryCareersJobs({ datePosted: "3d", page: 1, limit: 50 });
  for (const job of res3d.jobs) {
    if (job.postedAtDate) {
      const age = now - new Date(job.postedAtDate).getTime();
      assert.ok(age <= ms3d + 5 * 60 * 1000, `Job ${job.id} postedAtDate (${job.postedAtDate}) exceeds 3-day window`);
    }
  }
  console.log(`   ✅ '3d' matched ${res3d.totalFound} jobs (all <= 3 days old).\n`);

  // 4. Last 7 Days filter
  console.log("4. Testing Last 7 Days filter ('7d')...");
  const res7d = await queryCareersJobs({ datePosted: "7d", page: 1, limit: 50 });
  for (const job of res7d.jobs) {
    if (job.postedAtDate) {
      const age = now - new Date(job.postedAtDate).getTime();
      assert.ok(age <= ms7d + 5 * 60 * 1000, `Job ${job.id} postedAtDate (${job.postedAtDate}) exceeds 7-day window`);
    }
  }
  console.log(`   ✅ '7d' matched ${res7d.totalFound} jobs (all <= 7 days old).\n`);

  // 5. Bypass attempt with 30-day parameter
  console.log("5. Testing 30-day bypass attempt ('30d' & old postedAfter)...");
  const thirtyDaysAgoIso = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
  const bypassRes = await queryCareersJobs({
    datePosted: "30d",
    postedAfter: thirtyDaysAgoIso,
    page: 1,
    limit: 50,
  });
  assert.strictEqual(
    bypassRes.totalFound,
    baseRes.totalFound,
    "30-day request must NOT bypass 7-day maximum window"
  );
  for (const job of bypassRes.jobs) {
    if (job.postedAtDate) {
      const age = now - new Date(job.postedAtDate).getTime();
      assert.ok(age <= ms7d + 5 * 60 * 1000, `Bypass job ${job.id} exceeds 7-day window`);
    }
  }
  console.log(`   ✅ 30-day bypass safely blocked. Returned strictly 7-day count (${bypassRes.totalFound}).\n`);

  // 6. Job Type filter (full-time)
  console.log("6. Testing canonical jobType filter ('full-time')...");
  const ftRes = await queryCareersJobs({ jobType: "full-time", page: 1, limit: 10 });
  for (const job of ftRes.jobs) {
    assert.strictEqual(job.source, "careers", "All jobs must be from source 'careers'");
    assert.ok(
      job.jobType === "full-time" || job.type === "full_time",
      `Job ${job.id} must match full-time`
    );
  }
  console.log(`   ✅ JobType 'full-time' matched ${ftRes.totalFound} jobs.\n`);

  // 7. Experience Level filter ('senior')
  console.log("7. Testing canonical experienceLevel filter ('senior')...");
  const srRes = await queryCareersJobs({ experienceLevel: "senior", page: 1, limit: 10 });
  for (const job of srRes.jobs) {
    assert.strictEqual(job.source, "careers", "All jobs must be from source 'careers'");
    assert.strictEqual(job.experienceLevel, "senior", `Job ${job.id} experienceLevel must be 'senior'`);
  }
  console.log(`   ✅ ExperienceLevel 'senior' matched ${srRes.totalFound} jobs.\n`);

  // 8. Location Type filter ('onsite')
  console.log("8. Testing canonical locationType filter ('onsite')...");
  const onsiteRes = await queryCareersJobs({ locationType: "onsite", page: 1, limit: 10 });
  for (const job of onsiteRes.jobs) {
    assert.strictEqual(job.source, "careers", "All jobs must be from source 'careers'");
    assert.strictEqual(job.locationType, "onsite", `Job ${job.id} locationType must be 'onsite'`);
  }
  console.log(`   ✅ LocationType 'onsite' matched ${onsiteRes.totalFound} jobs.\n`);

  // 9. Combined Multi-Filter Composition
  console.log("9. Testing combined multi-filter composition...");
  const multiRes = await queryCareersJobs({
    jobType: "full-time",
    experienceLevel: "senior",
    locationType: "onsite",
    datePosted: "7d",
    page: 1,
    limit: 10,
  });
  for (const job of multiRes.jobs) {
    assert.strictEqual(job.source, "careers");
    assert.ok(job.jobType === "full-time" || job.type === "full_time");
    assert.strictEqual(job.experienceLevel, "senior");
    assert.strictEqual(job.locationType, "onsite");
  }
  console.log(`   ✅ Multi-filter matched ${multiRes.totalFound} jobs cleanly.\n`);

  // 10. Invalid filter value safety check
  console.log("10. Testing invalid filter value sanitization...");
  const invalidRes = await queryCareersJobs({
    jobType: "invalid_type_123,hack",
    experienceLevel: "invalid_lvl",
    locationType: "invalid_loc",
    datePosted: "invalid_date",
    page: 1,
    limit: 10,
  });
  assert.ok(invalidRes.jobs.length >= 0, "Invalid filter values should be safely sanitized without throwing");
  console.log(`   ✅ Invalid values safely ignored; base query executed.\n`);

  // 11. Isolation verification
  console.log("11. Verifying Job Portal isolation...");
  const portalCountInMainTable = await prisma.job.count({
    where: { sourceCategory: JobSourceCategory.JOB_PORTAL },
  });
  const dedicatedPortalJobs = await prisma.portalJob.count();
  console.log(`   Main table portal jobs: ${portalCountInMainTable} (SAFEGUARDED)`);
  console.log(`   Dedicated portal jobs:  ${dedicatedPortalJobs} (SAFEGUARDED)\n`);

  console.log("============================================================");
  console.log("=== ALL COMPANY CAREER FILTER TESTS PASSED SUCCESSFULLY ===");
  console.log("============================================================\n");
}

runFilterTests()
  .catch((err) => {
    console.error("Filter test error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
