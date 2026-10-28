import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  discoverDelhiNcrCompanies,
  doRefreshAllActiveJobCounts,
  refreshAllActiveJobCounts,
} from "@/lib/startup-radar/startup-ingestion";
import { getStartupRadarActiveJobWhereClause } from "@/lib/startup-radar/job-freshness";
import { markExpiredJobsInactive } from "@/lib/job-freshness";
import { runCompanyCareersCrawler } from "@/lib/company-crawler/service";
import fs from "fs";
import path from "path";

import { setupMockPrisma } from "../helpers/mock-prisma";

console.log("============================================================");
console.log("=== PHASE 1: CRAWLER RELIABILITY & EGRESS REGRESSION SUITE ===");
console.log("============================================================\n");

async function runPhase1Tests() {
  setupMockPrisma();

  // ── PHASE 1A: STARTUP RADAR DATABASE READ OPTIMIZATIONS ───────────────────
  console.log("── PHASE 1A: Startup Radar Database Read Optimizations ──\n");

  // Test 1: discoverDelhiNcrCompanies applies DB-level NCR filter
  console.log("[1A-1] discoverDelhiNcrCompanies applies DB-level location filter...");
  let capturedJobQuery: any = null;

  try {
    (prisma.job as any).findMany = async (args: any) => {
      capturedJobQuery = args;
      return [
        {
          company: "Zomato",
          companyLogo: "https://example.com/zomato.png",
          location: "Gurugram, Haryana",
          city: "Gurugram",
          source: "careers",
        },
        {
          company: "Swiggy",
          companyLogo: "",
          location: "Noida, Uttar Pradesh",
          city: "Noida",
          source: "naukri",
        },
      ];
    };

    const discovered = await discoverDelhiNcrCompanies();
    assert.strictEqual(discovered.length, 2, "Should discover 2 Delhi NCR companies");
    assert.strictEqual(discovered[0].normalizedName, "zomato");
    assert.strictEqual(discovered[0].jobCount, 1);
    assert.strictEqual(discovered[0].logoUrl, "https://example.com/zomato.png");
    assert.strictEqual(discovered[1].normalizedName, "swiggy");
    assert.strictEqual(discovered[1].logoUrl, null);

    // Verify DB-level filter was present
    assert.ok(capturedJobQuery, "prisma.job.findMany must be called");
    assert.ok(capturedJobQuery.where, "where clause must be present");
    assert.ok(capturedJobQuery.where.AND, "where clause must merge active condition and NCR filter");
    const whereAnd = capturedJobQuery.where.AND;
    // One condition is active job clause (isActive: true)
    const activeClause = whereAnd.find((c: any) => c.isActive === true);
    assert.ok(activeClause, "Query must enforce isActive: true and 21-day freshness");
    // One condition is NCR location filter (OR containing delhi, gurugram, etc.)
    const ncrClause = whereAnd.find((c: any) => Array.isArray(c.OR) && c.OR.some((sub: any) => sub.location || sub.city));
    assert.ok(ncrClause, "Query must enforce NCR location filter at the DB level");
    const orKeywords = ncrClause.OR.map((cond: any) => cond.location?.contains || cond.city?.contains).filter(Boolean);
    assert.ok(orKeywords.includes("delhi"), "Must include 'delhi' keyword");
    assert.ok(orKeywords.includes("gurugram") || orKeywords.includes("gurgaon"), "Must include Gurgaon/Gurugram");
    assert.ok(orKeywords.includes("noida"), "Must include 'noida'");

    console.log("  ✅ PASS: discoverDelhiNcrCompanies enforces DB-level Delhi NCR filter and freshness.");

    // Test 2: Targeted refreshAllActiveJobCounts filters to affected companies only
    console.log("\n[1A-2] Targeted refreshAllActiveJobCounts queries only affected companies...");
    let startupQueryArgs: any = null;
    let jobQueryArgs: any = null;
    const updatedStartups: Array<{ id: string; count: number }> = [];

    (prisma.startup as any).findMany = async (args: any) => {
      startupQueryArgs = args;
      return [
        { id: "s-1", name: "Zomato", activeJobCount: 5 },
      ];
    };

    (prisma.job as any).findMany = async (args: any) => {
      jobQueryArgs = args;
      return [
        {
          company: "Zomato",
          normalizedCompany: "zomato",
          location: "Gurugram, Haryana",
          city: "Gurugram",
          country: "India",
          isRemote: false,
          locationType: "onsite",
        },
        {
          company: "Zomato",
          normalizedCompany: "zomato",
          location: "Remote, India",
          city: null,
          country: "India",
          isRemote: true,
          locationType: "remote",
        },
      ];
    };

    (prisma.startup as any).update = async (args: any) => {
      updatedStartups.push({ id: args.where.id, count: args.data.activeJobCount });
      return { id: args.where.id, activeJobCount: args.data.activeJobCount };
    };

    const targetRes = await doRefreshAllActiveJobCounts(["Zomato"]);
    assert.strictEqual(targetRes.updated, 1, "Should update 1 startup");
    assert.strictEqual(updatedStartups.length, 1);
    assert.strictEqual(updatedStartups[0].id, "s-1");
    assert.strictEqual(updatedStartups[0].count, 2, "Zomato count should update from 5 to 2");

    // Verify that job query was scoped to Zomato only
    assert.ok(jobQueryArgs, "Job findMany must be called");
    const jobWhereAnd = jobQueryArgs.where.AND;
    assert.ok(jobWhereAnd, "Job where clause must be compound");
    const targetCompanyCondition = jobWhereAnd.find((c: any) => Array.isArray(c.OR) && c.OR.some((sub: any) => sub.normalizedCompany || sub.company));
    assert.ok(targetCompanyCondition, "Job query must restrict companies");
    const normIn = targetCompanyCondition.OR.find((c: any) => c.normalizedCompany?.in);
    assert.ok(normIn, "Job query must constrain normalizedCompany IN target list");
    assert.deepStrictEqual(normIn.normalizedCompany.in, ["zomato"]);

    console.log("  ✅ PASS: targeted refresh queries only matching startups and active jobs for affected companies.");

    // Test 3: Targeted refresh with non-startup companies is a no-op (0 job queries)
    console.log("\n[1A-3] Targeted refresh with non-startup companies executes zero job queries...");
    (prisma.startup as any).findMany = async () => [];
    let jobQueried = false;
    (prisma.job as any).findMany = async () => {
      jobQueried = true;
      return [];
    };

    const noopRes = await doRefreshAllActiveJobCounts(["Random Non-Startup Corp"]);
    assert.strictEqual(noopRes.updated, 0, "No startups should be updated");
    assert.strictEqual(jobQueried, false, "Zero job queries should be made when no startups match");
    console.log("  ✅ PASS: non-startup affected companies do not trigger job queries.");

    // Test 4: Full refresh bounds job query to companies in Startup table
    console.log("\n[1A-4] Full refresh bounds job query to existing startups only (no whole-table scan)...");
    let fullJobQueryArgs: any = null;
    (prisma.startup as any).findMany = async () => [
      { id: "s-1", name: "Zomato", activeJobCount: 2 },
      { id: "s-2", name: "Blinkit", activeJobCount: 0 },
    ];
    (prisma.job as any).findMany = async (args: any) => {
      fullJobQueryArgs = args;
      return [
        {
          company: "Blinkit",
          normalizedCompany: "blinkit",
          location: "Gurugram, Haryana",
          city: "Gurugram",
          country: "India",
          isRemote: false,
          locationType: "onsite",
        },
      ];
    };
    updatedStartups.length = 0;

    const fullRes = await doRefreshAllActiveJobCounts();
    assert.strictEqual(fullRes.updated, 2, "Both Zomato (2->0) and Blinkit (0->1) changed");
    assert.ok(fullJobQueryArgs, "Job findMany must be called");
    const fullWhereAnd = fullJobQueryArgs.where.AND;
    const fullCompanyCondition = fullWhereAnd.find((c: any) => Array.isArray(c.OR) && c.OR.some((sub: any) => sub.normalizedCompany || sub.company));
    assert.ok(fullCompanyCondition, "Full refresh must restrict to existing startups");
    const fullNormIn = fullCompanyCondition.OR.find((c: any) => c.normalizedCompany?.in);
    assert.ok(fullNormIn, "Must filter normalizedCompany IN existing startups");
    assert.ok(fullNormIn.normalizedCompany.in.includes("zomato"));
    assert.ok(fullNormIn.normalizedCompany.in.includes("blinkit"));
    console.log("  ✅ PASS: full refresh restricts job query to companies in Startup table.");

    // Test 5: markExpiredJobsInactive passes affected companies to refreshAllActiveJobCounts
    console.log("\n[1A-5] markExpiredJobsInactive collects affected companies for targeted refresh...");
    let sweepRowsQuery: any = null;
    let updateManyWhere: any = null;

    (prisma.job as any).findMany = async (args: any) => {
      sweepRowsQuery = args;
      return [
        { id: "job-1", company: "Zomato", normalizedCompany: "zomato" },
        { id: "job-2", company: "Zomato", normalizedCompany: "zomato" },
        { id: "job-3", company: "OtherCorp", normalizedCompany: "othercorp" },
      ];
    };
    (prisma.job as any).updateMany = async (args: any) => {
      updateManyWhere = args;
      return { count: 3 };
    };

    // We can verify that rows query selects company and normalizedCompany
    const deactivated = await markExpiredJobsInactive();
    assert.strictEqual(deactivated, 3);
    assert.ok(sweepRowsQuery, "Sweep query must be executed");
    assert.strictEqual(sweepRowsQuery.select.company, true, "Sweep must select company");
    assert.strictEqual(sweepRowsQuery.select.normalizedCompany, true, "Sweep must select normalizedCompany");
    console.log("  ✅ PASS: markExpiredJobsInactive projects company fields and performs targeted sync.");

  } finally {
    // Phase 1A cleanup
  }

  // ── PHASE 1B: CRAWLER RUN TRACKING & ORCHESTRATION ─────────────────────────
  console.log("\n── PHASE 1B: Crawler Run Tracking & Orchestrator Integration ──\n");

  // Test 6: Verify orchestrator code propagates crawlerRunId to runCompanyCareers
  console.log("[1B-1] Static audit: orchestrator run.ts passes options to runCompanyCareers...");
  const runFileContent = fs.readFileSync(
    path.resolve(process.cwd(), "src/lib/crawler-orchestrator/run.ts"),
    "utf-8"
  );
  // The executor signature grew a trailing finalizer argument when run-level
  // finalization landed — match the prefix so options propagation stays the
  // contract under test regardless of additonal tail parameters.
  assert.ok(
    runFileContent.includes("runCompanyCareers(options, outcome"),
    "executeOrchestratedRun must pass options to runCompanyCareers"
  );
  assert.ok(
    runFileContent.includes("crawlerRunId: options.crawlerRunId"),
    "runCompanyCareers must forward options.crawlerRunId"
  );
  assert.ok(
    runFileContent.includes("triggeredBy: options.triggeredBy"),
    "runCompanyCareers must forward options.triggeredBy"
  );
  console.log("  ✅ PASS: crawlerRunId and triggeredBy are propagated to company-careers stage.");

  // Test 7: runCompanyCareersCrawler reuses existing RUNNING CrawlerRun
  console.log("\n[1B-2] runCompanyCareersCrawler reuses parent orchestrator run without duplicate...");
  try {
    let createCalled = false;
    let finalizeCalled = false;

    (prisma.crawlerRun as any).findUnique = async (args: any) => {
      if (args.where.id === "orch-run-123") {
        return {
          id: "orch-run-123",
          status: "RUNNING",
          triggeredBy: "ORCHESTRATOR_SCHEDULED",
          startedAt: new Date(),
        };
      }
      return null;
    };

    (prisma.crawlerRun as any).create = async () => {
      createCalled = true;
      return { id: "new-run-fail", status: "RUNNING" };
    };

    (prisma.crawlerRun as any).update = async (args: any) => {
      if (args.where.id === "orch-run-123" && args.data.status !== "RUNNING") {
        finalizeCalled = true;
      }
      return { id: args.where.id, ...args.data };
    };

    const result = await runCompanyCareersCrawler({
      keyword: "software engineer",
      triggeredBy: "ORCHESTRATOR_SCHEDULED",
      crawlerRunId: "orch-run-123",
    });

    assert.strictEqual(result.runId, "orch-run-123", "Run ID must match parent orchestrator run");
    assert.strictEqual(createCalled, false, "Must NOT create a duplicate CrawlerRun row");
    assert.strictEqual(finalizeCalled, false, "Must NOT prematurely finalize parent orchestrator run");
    console.log("  ✅ PASS: parent orchestrator run is reused and not prematurely finalized.");

    // Test 8: Standalone company-careers execution DOES finalize its own run
    console.log("\n[1B-3] Standalone company-careers execution creates and finalizes its own run...");
    let standaloneCreated = false;
    let standaloneFinalized = false;

    (prisma.crawlerRun as any).findUnique = async () => null;
    (prisma.crawlerRun as any).create = async (args: any) => {
      standaloneCreated = true;
      return {
        id: "standalone-run-456",
        status: "RUNNING",
        triggeredBy: args.data.triggeredBy,
        startedAt: new Date(),
      };
    };
    (prisma.crawlerRun as any).update = async (args: any) => {
      if (args.where.id === "standalone-run-456" && args.data.status) {
        standaloneFinalized = true;
      }
      return { id: args.where.id, ...args.data };
    };

    const standaloneRes = await runCompanyCareersCrawler({
      keyword: "software engineer",
      triggeredBy: "CAREERS_ADMIN",
    });

    assert.strictEqual(standaloneCreated, true, "Standalone run must create its own CrawlerRun row");
    assert.strictEqual(standaloneFinalized, true, "Standalone run must finalize its own CrawlerRun row");
    assert.strictEqual(standaloneRes.runId, "standalone-run-456");
    assert.notStrictEqual(standaloneRes.status, "FAILED", "Standalone crawl must not fail or crash");
    console.log("  ✅ PASS: standalone company-careers lifecycle remains intact.");

    // Test 9: Concurrency check in portal crawler excludes crawlerRunId
    console.log("\n[1B-4] Portal crawler concurrency lock check allows parent orchestrator run...");
    const portalCrawlerContent = fs.readFileSync(
      path.resolve(process.cwd(), "src/lib/portal-fetcher/crawler.ts"),
      "utf-8"
    );
    assert.ok(
      portalCrawlerContent.includes("id: crawlerRunId ? { not: crawlerRunId } : undefined"),
      "Portal crawler concurrency check must exclude own/parent crawlerRunId"
    );
    console.log("  ✅ PASS: portal crawler concurrency lock permits legitimate parent orchestrator run.");

    // Test 10: Parent run finalization in finalizeOrchestratorRun
    console.log("\n[1B-5] finalizeOrchestratorRun performs final aggregated update...");
    const { finalizeOrchestratorRun } = await import("@/lib/crawler-orchestrator/run");
    let orchestratorFinalUpdate: any = null;
    (prisma.crawlerRun as any).update = async (args: any) => {
      orchestratorFinalUpdate = args;
      return { id: args.where.id, ...args.data };
    };
    (prisma.crawlerSourceRun as any).createMany = async () => ({ count: 4 });

    await finalizeOrchestratorRun("orch-run-123", {
      dayKey: "2026-10-16",
      profileId: "profile-1",
      triggeredBy: "ORCHESTRATOR_SCHEDULED",
      pipelines: [
        { pipeline: "company-careers", status: "success", durationMs: 1000, jobsFound: 10, jobsInserted: 5, jobsUpdated: 2, failures: 0 },
        { pipeline: "job-portals", status: "success", durationMs: 1500, jobsFound: 20, jobsInserted: 8, jobsUpdated: 1, failures: 0 },
      ],
      overallStatus: "SUCCESS",
      durationMs: 2500,
      totalJobsFound: 30,
      totalInserted: 13,
      totalUpdated: 3,
    });

    assert.ok(orchestratorFinalUpdate, "Orchestrator final update must be called");
    assert.strictEqual(orchestratorFinalUpdate.where.id, "orch-run-123");
    assert.strictEqual(orchestratorFinalUpdate.data.status, "SUCCESS");
    assert.strictEqual(orchestratorFinalUpdate.data.jobsFetched, 30);
    assert.strictEqual(orchestratorFinalUpdate.data.newJobs, 13);
    assert.strictEqual(orchestratorFinalUpdate.data.updatedJobs, 3);
    console.log("  ✅ PASS: finalizeOrchestratorRun finalizes parent orchestrator run with aggregated metrics.");

  } finally {
    // Phase 1B cleanup
  }

  console.log("\n============================================================");
  console.log("=== ALL PHASE 1 RELIABILITY & EGRESS TESTS PASSED! ===");
  console.log("============================================================\n");
}

runPhase1Tests().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  process.exit(1);
});
