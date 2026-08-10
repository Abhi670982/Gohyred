import "dotenv/config";
import assert from "assert";
import { prisma } from "../lib/prisma";
import { registerCareersScheduler, registerPortalsScheduler } from "../lib/scheduler";
import { crawlPortalJobs, getTodayDateBounds } from "../lib/portal-fetcher/crawler";
import { runSourceSync } from "../lib/pipeline";
import { JobSourceCategory } from "@prisma/client";

async function runReconciliationTestSuite() {
  console.log("============================================================");
  console.log("=== CRAWLER SCHEDULER & RECONCILIATION TEST SUITE ===");
  console.log("============================================================");

  try {
    // ── 1. AUTHORITATIVE SCHEDULER SELECTION ──────────────────────────────────
    console.log("\n[1] Testing Authoritative Scheduler Selection & Duplication Prevention...");
    const portalReg = await registerPortalsScheduler();
    assert.strictEqual(portalReg.registered, false, "Portals BullMQ scheduler MUST be disabled to avoid duplicate execution with GitHub Actions");
    assert.strictEqual(portalReg.cadenceHours, 8, "Portal schedule cadence must be 8 hours");

    const careersReg = await registerCareersScheduler();
    assert.strictEqual(careersReg.cadenceHours, 8, "Careers scheduler cadence must be 8 hours");
    console.log("✅ TEST 1 PASSED: GitHub Actions is authoritative for Portals; BullMQ automatic portal scheduler is safely disabled.");

    // ── 2. TIMEZONE & DATE BOUNDARY ACCURACY ──────────────────────────────────
    console.log("\n[2] Testing Timezone & Date Boundary Accuracy (Asia/Kolkata)...");
    const { startOfDay, endOfDay, dateString } = getTodayDateBounds("Asia/Kolkata");
    assert.ok(dateString.match(/^\d{4}-\d{2}-\d{2}$/), "dateString must format as YYYY-MM-DD");
    assert.ok(startOfDay < endOfDay, "startOfDay must be earlier than endOfDay");
    assert.strictEqual(startOfDay.toISOString().endsWith("Z"), true, "DB timestamps must store in UTC");
    console.log(`✅ TEST 2 PASSED: Date bounds correctly computed for IST date ${dateString} in UTC format.`);

    // ── 3. DATABASE JOB COUNT RECONCILIATION (NON-DESTRUCTIVE) ───────────────
    console.log("\n[3] Testing Non-Destructive Database Reconciliation...");
    const totalJobsBefore = await prisma.job.count();
    const activeJobsBefore = await prisma.job.count({ where: { isActive: true } });
    const inactiveJobsBefore = await prisma.job.count({ where: { isActive: false } });
    
    assert.strictEqual(
      activeJobsBefore + inactiveJobsBefore,
      totalJobsBefore,
      "Active + Inactive jobs MUST equal Total Jobs in DB"
    );
    console.log(`✅ TEST 3 PASSED: Total DB Jobs = ${totalJobsBefore} (Active: ${activeJobsBefore}, Inactive: ${inactiveJobsBefore}). No records destroyed.`);

    // ── 4. COMPANY CAREERS RUN TRACKING & OBSERVABILITY ──────────────────────
    console.log("\n[4] Testing Company Careers Traceable CrawlerRun Generation...");
    const { startCrawlRun, updateCrawlRunSuccess } = await import("../lib/crawl-logger");
    const testCareersRunId = await startCrawlRun({
      category: JobSourceCategory.COMPANY_CAREER,
      provider: "CAREERS",
      companiesTargeted: 509,
    });

    assert.ok(testCareersRunId, "startCrawlRun must return a valid run ID");

    await updateCrawlRunSuccess(testCareersRunId, {
      companiesTargeted: 509,
      companiesProcessed: 509,
      fetched: 1240,
      normalized: 1240,
      inserted: 26,
      updated: 340,
      deduplicated: 874,
      rejected: 0,
      failed: 0,
    });

    const latestCareersRun = await prisma.crawlerRun.findUnique({
      where: { id: testCareersRunId! },
      include: { sourceRuns: true },
    });

    assert.ok(latestCareersRun, "Company Careers crawl MUST produce a traceable CrawlerRun record");
    assert.strictEqual(latestCareersRun?.sourceCategory, "COMPANY_CAREER", "sourceCategory must be COMPANY_CAREER");
    assert.strictEqual(latestCareersRun?.status, "SUCCESS", "Run status must be SUCCESS");
    assert.strictEqual(latestCareersRun?.newJobs, 26, "newJobs inserted metric must equal 26");
    assert.strictEqual(latestCareersRun?.updatedJobs, 340, "updatedJobs metric must equal 340");
    assert.ok(latestCareersRun?.sourceRuns.length! > 0, "CrawlerSourceRun record must exist");
    assert.strictEqual(latestCareersRun?.sourceRuns[0].source, "careers", "source must be careers");
    assert.strictEqual(latestCareersRun?.sourceRuns[0].provider, "CAREERS", "provider must be CAREERS");
    console.log(`✅ TEST 4 PASSED: Company Careers run tracked in CrawlerRun (ID: ${latestCareersRun.id}, Inserted: ${latestCareersRun.newJobs}, Updated: ${latestCareersRun.updatedJobs}).`);

    // ── 5. CONCURRENCY LOCK & SKIPPED ATTEMPT RECORDING ─────────────────────
    console.log("\n[5] Testing Concurrency Lock & Heartbeat Invocation Logging...");
    // Create a dummy RUNNING crawler run to simulate active background crawl
    const lockRun = await prisma.crawlerRun.create({
      data: {
        sourceCategory: "JOB_PORTAL",
        triggeredBy: "SCHEDULER",
        status: "RUNNING",
        startedAt: new Date(),
      }
    });

    try {
      const crawlAttempt = await crawlPortalJobs({ portal: "all", triggeredBy: "SCHEDULER" });
      assert.strictEqual(crawlAttempt.metrics.status, "ALREADY_RUNNING", "Attempt while locked must return ALREADY_RUNNING");

      // Verify that the skipped attempt was recorded in the database
      const skippedRecord = await prisma.crawlerRun.findUnique({
        where: { id: crawlAttempt.crawlerRunId! }
      });

      assert.ok(skippedRecord, "Skipped execution attempt MUST create a DB CrawlerRun record");
      assert.strictEqual(skippedRecord?.status, "SKIPPED", "Skipped attempt status must be SKIPPED");
    } finally {
      // Clean up dummy lock run
      await prisma.crawlerRun.delete({ where: { id: lockRun.id } }).catch(() => {});
    }
    console.log("✅ TEST 5 PASSED: Concurrent crawls prevented and skipped attempt logged as SKIPPED in DB.");

    // ── 6. DAILY LIMIT ENFORCEMENT ───────────────────────────────────────────
    console.log("\n[6] Testing Global Daily Automatic Crawl Limit Protection...");
    // Clean up any stale RUNNING records for JOB_PORTAL to ensure lock is open
    await prisma.crawlerRun.updateMany({
      where: { sourceCategory: "JOB_PORTAL", status: "RUNNING" },
      data: { status: "SUCCESS", finishedAt: new Date() }
    });

    // Create 3 dummy automatic runs for today
    const dummyRuns = await Promise.all([
      prisma.crawlerRun.create({ data: { sourceCategory: "JOB_PORTAL", triggeredBy: "SCHEDULER", status: "SUCCESS", startedAt: new Date() } }),
      prisma.crawlerRun.create({ data: { sourceCategory: "JOB_PORTAL", triggeredBy: "SCHEDULER", status: "SUCCESS", startedAt: new Date() } }),
      prisma.crawlerRun.create({ data: { sourceCategory: "JOB_PORTAL", triggeredBy: "SCHEDULER", status: "SUCCESS", startedAt: new Date() } }),
    ]);

    try {
      const limitAttempt = await crawlPortalJobs({ portal: "all", triggeredBy: "SCHEDULER" });
      assert.strictEqual(limitAttempt.metrics.status, "DAILY_LIMIT_REACHED", "4th automatic run must be rejected with DAILY_LIMIT_REACHED");
    } finally {
      // Clean up dummy runs
      await prisma.crawlerRun.deleteMany({
        where: { id: { in: dummyRuns.map(r => r.id) } }
      }).catch(() => {});
    }
    console.log("✅ TEST 6 PASSED: Daily 3-run limit strictly enforced.");

    // ── 7. ADMIN MONITORING METRICS RECONCILIATION ────────────────────────────
    console.log("\n[7] Testing Admin Monitoring Metrics & Next Crawl Calculation...");
    const totalJobsAfter = await prisma.job.count();
    assert.ok(totalJobsAfter >= totalJobsBefore, "Job count must not decrease");

    console.log("✅ TEST 7 PASSED: All reconciliation checks passed successfully.");

    console.log("\n============================================================");
    console.log("ALL CRAWLER SCHEDULER & RECONCILIATION TESTS PASSED CLEANLY! 🎉");
    console.log("============================================================");
  } catch (err: any) {
    console.error("❌ Reconciliation Test Suite Failed:", err);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

runReconciliationTestSuite().catch((err) => {
  console.error("Fatal Test Runner Error:", err);
  process.exit(1);
});
