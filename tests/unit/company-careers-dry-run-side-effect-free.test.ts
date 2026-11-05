/**
 * Company Careers Crawler — Side-Effect-Free Dry-Run Test Suite
 *
 * Verifies that diagnostic / dry-run crawler executions:
 * 1. Do NOT create or update any CrawlerRun records in the database.
 * 2. Do NOT publish live status entries (in Redis or in-memory fallback).
 * 3. Use an in-memory run representation with a generated or passed run ID.
 * 4. In contrast, non-dry-run (production) runs correctly create DB runs and publish live status.
 *
 * Fully offline: globalThis.fetch is stubbed so no network calls are made.
 */

import assert from "assert";
import { runCompanyCareersCrawler } from "@/lib/company-crawler/service";
import { prisma } from "@/lib/prisma";
import {
  getCompanyCrawlerLiveStatus,
  __resetCompanyCrawlerLiveStatusForTests,
  __getActiveCompanyCrawlerLiveRunForTests,
} from "@/lib/company-crawler/live-status";
import * as lockModule from "@/lib/company-crawler/lock";

async function runDryRunTestSuite() {
  console.log("============================================================");
  console.log("=== COMPANY CAREERS DRY-RUN SIDE-EFFECT-FREE TEST SUITE ===");
  console.log("============================================================\n");

  // Track database operations
  let dbCrawlerRunCreateCount = 0;
  let dbCrawlerRunUpdateCount = 0;
  let dbCrawlerRunFindCount = 0;

  // Save originals
  const originalFetch = (globalThis as any).fetch;
  const originalCreate = prisma.crawlerRun.create;
  const originalUpdate = prisma.crawlerRun.update;
  const originalFindUnique = prisma.crawlerRun.findUnique;
  const originalAcquireLock = lockModule.acquireCompanyCrawlerLock;
  const originalReleaseLock = lockModule.releaseCompanyCrawlerLock;

  // Stub fetch to return empty response immediately (offline, no network)
  (globalThis as any).fetch = async (url: string) => {
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({ jobs: [] }),
      text: async () => JSON.stringify({ jobs: [] }),
    };
  };

  // Install test spies/stubs on prisma
  (prisma.crawlerRun as any).create = async (args: any) => {
    dbCrawlerRunCreateCount++;
    return {
      id: "mock-prod-run-id",
      status: "RUNNING",
      triggeredBy: args.data.triggeredBy,
      startedAt: args.data.startedAt,
      totalSources: args.data.totalSources,
    };
  };

  (prisma.crawlerRun as any).update = async (args: any) => {
    dbCrawlerRunUpdateCount++;
    return { id: args.where.id, status: args.data.status };
  };

  (prisma.crawlerRun as any).findUnique = async (args: any) => {
    dbCrawlerRunFindCount++;
    return null;
  };

  (lockModule as any).acquireCompanyCrawlerLock = async (runId: string) => {
    return { acquired: true, owner: runId, ttlMs: 300000 };
  };

  (lockModule as any).releaseCompanyCrawlerLock = async (runId: string) => {
    return true;
  };

  try {
    // ── TEST 1: Diagnostic Dry-Run produces ZERO database or Redis telemetry side effects ──
    console.log("[Test 1] Executing runCompanyCareersCrawler with dryRun: true...");
    __resetCompanyCrawlerLiveStatusForTests();
    dbCrawlerRunCreateCount = 0;
    dbCrawlerRunUpdateCount = 0;
    dbCrawlerRunFindCount = 0;

    const dryRunResult = await runCompanyCareersCrawler({
      keyword: "software engineer",
      triggeredBy: "MANUAL_DIAGNOSTIC_DRY_RUN",
      dryRun: true,
      maxBoards: 1,
    });

    console.log("  Dry-run result:", {
      runId: dryRunResult.runId,
      status: dryRunResult.status,
      jobsFetched: dryRunResult.jobsFetched,
    });

    assert.strictEqual(
      dbCrawlerRunCreateCount,
      0,
      "prisma.crawlerRun.create MUST NOT be called during dry-run"
    );
    assert.strictEqual(
      dbCrawlerRunUpdateCount,
      0,
      "prisma.crawlerRun.update (finalizeRun) MUST NOT be called during dry-run"
    );
    assert.strictEqual(
      dbCrawlerRunFindCount,
      0,
      "prisma.crawlerRun.findUnique MUST NOT be called during dry-run"
    );

    const dryLiveStatus = await getCompanyCrawlerLiveStatus();
    assert.strictEqual(
      dryLiveStatus,
      null,
      "Live status MUST NOT be published or modified during dry-run"
    );
    assert.strictEqual(
      __getActiveCompanyCrawlerLiveRunForTests(),
      null,
      "activeRun MUST be null during dry-run"
    );

    assert.ok(dryRunResult.runId, "dry-run returns an in-memory runId");
    assert.strictEqual(dryRunResult.status, "SUCCESS");
    console.log("  ✓ Diagnostic dry-run is 100% side-effect-free (no DB CrawlerRun, no live status)!");

    // ── TEST 2: Preserves passed crawlerRunId in-memory if supplied ──
    console.log("\n[Test 2] Executing dry-run with custom in-memory crawlerRunId...");
    __resetCompanyCrawlerLiveStatusForTests();
    const customRunId = "my-test-dry-run-uuid-12345";
    const customResult = await runCompanyCareersCrawler({
      keyword: "software engineer",
      triggeredBy: "MANUAL_DIAGNOSTIC_DRY_RUN",
      crawlerRunId: customRunId,
      dryRun: true,
      maxBoards: 1,
    });
    assert.strictEqual(customResult.runId, customRunId, "custom in-memory runId preserved");
    assert.strictEqual(dbCrawlerRunCreateCount, 0, "no DB create for custom runId in dry-run");
    assert.strictEqual(dbCrawlerRunFindCount, 0, "no DB findUnique for custom runId in dry-run");
    assert.strictEqual(await getCompanyCrawlerLiveStatus(), null, "no live status for custom runId in dry-run");
    console.log("  ✓ Custom crawlerRunId preserved in-memory without querying DB!");

    // ── TEST 3: Production (dryRun: false) retains full telemetry ──
    console.log("\n[Test 3] Executing production runCompanyCareersCrawler (dryRun: false, stubbed fetch)...");
    __resetCompanyCrawlerLiveStatusForTests();
    dbCrawlerRunCreateCount = 0;
    dbCrawlerRunUpdateCount = 0;

    const prodResult = await runCompanyCareersCrawler({
      keyword: "software engineer",
      triggeredBy: "COMPANY_CAREER_GH_ACTIONS",
      dryRun: false,
      maxBoards: 1,
    });

    assert.strictEqual(
      dbCrawlerRunCreateCount,
      1,
      "prisma.crawlerRun.create MUST be called for production runs"
    );
    assert.strictEqual(
      dbCrawlerRunUpdateCount,
      1,
      "prisma.crawlerRun.update (finalizeRun) MUST be called for production runs"
    );
    assert.strictEqual(prodResult.runId, "mock-prod-run-id");

    const prodLiveStatus = await getCompanyCrawlerLiveStatus();
    assert.ok(prodLiveStatus !== null, "Live status MUST be published for production runs");
    assert.strictEqual(prodLiveStatus?.runId, "mock-prod-run-id");
    console.log("  ✓ Production run preserves all DB and live status telemetry!");

    console.log("\n============================================================");
    console.log("ALL DRY-RUN SIDE-EFFECT-FREE TESTS PASSED! 🎉");
    console.log("============================================================\n");
  } finally {
    // Restore originals
    (globalThis as any).fetch = originalFetch;
    (prisma.crawlerRun as any).create = originalCreate;
    (prisma.crawlerRun as any).update = originalUpdate;
    (prisma.crawlerRun as any).findUnique = originalFindUnique;
    (lockModule as any).acquireCompanyCrawlerLock = originalAcquireLock;
    (lockModule as any).releaseCompanyCrawlerLock = originalReleaseLock;
    __resetCompanyCrawlerLiveStatusForTests();
  }
}

runDryRunTestSuite().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
