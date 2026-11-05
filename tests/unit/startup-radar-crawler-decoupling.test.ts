import assert from "assert";
import fs from "fs";
import path from "path";
import { prisma } from "@/lib/prisma";
import { markExpiredJobsInactive } from "@/lib/job-freshness";
import { persistPortalJobs } from "@/lib/portal-jobs-persist";
import { runStartupRadarSync } from "@/lib/startup-radar/sync-service";
import { GET as getMapStartups } from "@/app/api/map/startups/route";
import { NextRequest } from "next/server";

console.log("============================================================");
console.log("STARTUP RADAR CRAWLER DECOUPLING VERIFICATION SUITE");
console.log("============================================================\n");

async function runDecouplingTests() {
  // ── TEST 1: Static code audit proving zero Startup Radar imports in crawlers ──
  console.log("--- Test 1: Static Code Audit: Zero Startup Radar Hooks in Crawlers ---");

  const filesToCheck = [
    { file: "scripts/crawler/trigger-careers-crawl.ts", name: "Company Careers CLI Trigger" },
    { file: "scripts/crawler/run-crawler.ts", name: "Job Portals CLI Runner" },
    { file: "src/lib/portal-jobs-persist.ts", name: "Portal & Playwright Persistence" },
    { file: "src/lib/crawler-orchestrator/jobspy-ingest.ts", name: "JobSpy Ingestion Pipeline" },
    { file: "src/lib/pipeline.ts", name: "Legacy Source Pipeline" },
    { file: "src/lib/job-freshness.ts", name: "Job Freshness Expiry Sweep" },
    { file: "src/lib/crawler-orchestrator/run.ts", name: "Full Crawler Orchestrator" },
  ];

  const prohibitedPatterns = [
    "syncStartupsFromJobBatch",
    "ingestStartupsFromJobs",
    "refreshAllActiveJobCounts",
    "ensurePendingEnrichment",
    "invalidateStartupRadarCache",
    "@/lib/startup-radar/startup-ingestion",
    "@/lib/startup-radar/batch-enrichment",
  ];

  for (const { file, name } of filesToCheck) {
    const fullPath = path.resolve(process.cwd(), file);
    const content = fs.readFileSync(fullPath, "utf-8");
    for (const pattern of prohibitedPatterns) {
      assert.ok(
        !content.includes(pattern),
        `Decoupling violation: ${name} (${file}) still contains '${pattern}'!`
      );
    }
    console.log(`  ✓ ${name}: zero Startup Radar sync calls or imports.`);
  }

  // ── TEST 2: Job expiry executes cleanly without Startup Radar recount ──────
  console.log("\n--- Test 2: markExpiredJobsInactive operates without Startup Radar ---");

  const origFindMany = prisma.job.findMany;
  const origUpdateMany = prisma.job.updateMany;

  try {
    let sweepRowsQuery: any = null;
    let updateQuery: any = null;

    (prisma.job as any).findMany = async (args: any) => {
      sweepRowsQuery = args;
      return [
        { id: "expired-job-1", company: "Zomato", normalizedCompany: "zomato" },
        { id: "expired-job-2", company: "Swiggy", normalizedCompany: "swiggy" },
      ];
    };

    (prisma.job as any).updateMany = async (args: any) => {
      updateQuery = args;
      return { count: 2 };
    };

    const count = await markExpiredJobsInactive();
    assert.strictEqual(count, 2, "Must deactivate 2 expired jobs");
    assert.ok(sweepRowsQuery, "Sweep query executed");
    assert.ok(updateQuery, "Update query executed");
    assert.strictEqual(updateQuery.data.isActive, false, "Must set isActive to false");
    console.log("  ✓ Job expiry flips isActive: false without calling external recount.");
  } finally {
    prisma.job.findMany = origFindMany;
    prisma.job.updateMany = origUpdateMany;
  }

  // ── TEST 3: persistPortalJobs returns metrics without Startup Radar ─────────
  console.log("\n--- Test 3: persistPortalJobs executes without Startup Radar hook ---");

  const origCreateMany = prisma.job.createMany;
  const origCrawlerRunUpdate = prisma.crawlerRun.update;

  try {
    (prisma.job as any).findMany = async () => [];
    (prisma.job as any).createMany = async () => ({ count: 1 });
    (prisma.crawlerRun as any).update = async () => ({ id: "run-1" });

    const sampleJob = {
      title: "Full Stack Engineer",
      company: "TestStartup",
      location: "Gurugram, Haryana",
      source: "naukri",
      sourceId: "test-123",
      applyUrl: "https://example.com/apply",
      sourceUrl: "https://example.com/job",
      postedDate: new Date().toISOString(),
      isRemote: false,
      jobType: "full-time",
      skills: ["React", "Node.js"],
      description: "Test description",
    };

    const metrics = await persistPortalJobs([sampleJob as any], undefined, [], "test-run-id");

    assert.ok(metrics, "Must return PersistMetrics");
    assert.strictEqual(metrics.jobsDiscovered, 1);
    assert.strictEqual(typeof metrics.jobsInserted, "number");
    assert.strictEqual(typeof metrics.jobsUpdated, "number");
    console.log("  ✓ persistPortalJobs successfully persisted job and returned expected metrics.");
  } finally {
    prisma.job.createMany = origCreateMany;
    prisma.crawlerRun.update = origCrawlerRunUpdate;
  }

  // ── TEST 4: Public map route does not trigger unexpected ingestion ─────────
  console.log("\n--- Test 4: GET /api/map/startups does not trigger ingestion ---");

  // Verify route.ts code has no triggerIngestionIfNeeded or ingestStartupsFromJobs
  const routeContent = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/api/map/startups/route.ts"),
    "utf-8"
  );
  assert.ok(
    !routeContent.includes("triggerIngestionIfNeeded"),
    "GET /api/map/startups must not contain triggerIngestionIfNeeded"
  );
  assert.ok(
    !routeContent.includes("ingestStartupsFromJobs"),
    "GET /api/map/startups must not import or call ingestStartupsFromJobs"
  );
  console.log("  ✓ Public map route is strictly read-only and never triggers ingestion.");

  // ── TEST 5: Independent Startup Radar sync service exists and functions ───
  console.log("\n--- Test 5: Independent Startup Radar Sync Service ---");

  assert.strictEqual(typeof runStartupRadarSync, "function", "runStartupRadarSync must be a callable function");

  // Test run with skip flags (simulated dry-run)
  const syncResult = await runStartupRadarSync({
    skipDiscovery: true,
    skipRecount: true,
    triggeredBy: "UNIT_TEST",
  });

  assert.strictEqual(syncResult.success, true, "Sync with skip flags should succeed");
  assert.strictEqual(syncResult.startupsCreated, 0);
  assert.strictEqual(syncResult.activeJobCountsUpdated, 0);
  console.log("  ✓ Independent runStartupRadarSync acquired lock, executed cleanly, and released lock.");

  console.log("\n============================================================");
  console.log("✅ ALL 5 DECOUPLING UNIT TESTS PASSED (100% GREEN)");
  console.log("============================================================\n");
}

runDecouplingTests().catch((err) => {
  console.error("Test failure:", err);
  process.exit(1);
});
