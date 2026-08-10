import assert from "assert";
import { prisma } from "../lib/prisma";
import { startCrawlRun, updateCrawlRunSuccess, updateCrawlRunFailure } from "../lib/crawl-logger";
import { JobSourceCategory } from "@prisma/client";

async function runCrawlHistoryTests() {
  console.log("\n============================================================");
  console.log("=== RUNNING CRAWL HISTORY & CRAWLRUN PERSISTENCE TESTS ===");
  console.log("============================================================\n");

  // 1. Test starting a crawl run
  console.log("1. Testing startCrawlRun()...");
  const runId = await startCrawlRun({
    category: JobSourceCategory.COMPANY_CAREER,
    provider: "CAREERS",
    companiesTargeted: 509,
  });
  assert.ok(runId, "startCrawlRun should return a valid CrawlRun ID");

  const initialRecord = await prisma.crawlRun.findUnique({ where: { id: runId! } });
  assert.ok(initialRecord, "CrawlRun record must exist in DB");
  assert.strictEqual(initialRecord?.status, "RUNNING", "Status must initially be RUNNING");
  assert.strictEqual(initialRecord?.companiesTargeted, 509);
  console.log(`   ✅ CrawlRun ${runId} created with status RUNNING.\n`);

  // 2. Test completing a successful crawl run
  console.log("2. Testing updateCrawlRunSuccess()...");
  await updateCrawlRunSuccess(runId, {
    companiesTargeted: 509,
    companiesProcessed: 509,
    fetched: 250,
    normalized: 245,
    inserted: 10,
    updated: 235,
    deduplicated: 5,
    rejected: 0,
    failed: 0,
  });

  const successRecord = await prisma.crawlRun.findUnique({ where: { id: runId! } });
  assert.strictEqual(successRecord?.status, "SUCCESS", "Status must be updated to SUCCESS");
  assert.ok(successRecord?.completedAt, "completedAt must be set");
  assert.ok(typeof successRecord?.durationMs === "number", "durationMs must be calculated");
  assert.strictEqual(successRecord?.jobsFetched, 250);
  assert.strictEqual(successRecord?.jobsInserted, 10);
  assert.strictEqual(successRecord?.jobsUpdated, 235);
  console.log(`   ✅ CrawlRun ${runId} updated to SUCCESS with accurate metrics.\n`);

  // 3. Test failure logging
  console.log("3. Testing updateCrawlRunFailure()...");
  const failRunId = await startCrawlRun({
    category: JobSourceCategory.COMPANY_CAREER,
    provider: "CAREERS",
    companiesTargeted: 509,
  });
  assert.ok(failRunId);

  await updateCrawlRunFailure(failRunId, "Test connection timeout to ATS endpoint");
  const failedRecord = await prisma.crawlRun.findUnique({ where: { id: failRunId! } });
  assert.strictEqual(failedRecord?.status, "FAILED");
  assert.strictEqual(failedRecord?.errorMessage, "Test connection timeout to ATS endpoint");
  console.log(`   ✅ CrawlRun ${failRunId} updated to FAILED with error message.\n`);

  // 4. Test stale RUNNING run interruption cleanup
  console.log("4. Testing stale RUNNING run cleanup on new crawl start...");
  const staleRun = await prisma.crawlRun.create({
    data: {
      category: JobSourceCategory.COMPANY_CAREER,
      provider: "CAREERS",
      status: "RUNNING",
      startedAt: new Date(Date.now() - 2 * 60 * 60 * 1000), // 2 hours ago
      companiesTargeted: 509,
    },
  });

  // Starting a new crawl should auto-interrupt the 2-hour-old stale run
  const newRunId = await startCrawlRun({
    category: JobSourceCategory.COMPANY_CAREER,
    provider: "CAREERS",
    companiesTargeted: 509,
  });

  const cleanedStaleRecord = await prisma.crawlRun.findUnique({ where: { id: staleRun.id } });
  assert.strictEqual(cleanedStaleRecord?.status, "INTERRUPTED", "Stale RUNNING run must be marked INTERRUPTED");
  assert.ok(cleanedStaleRecord?.errorMessage?.includes("restarted"));
  console.log(`   ✅ Stale CrawlRun ${staleRun.id} automatically cleaned up to INTERRUPTED.\n`);

  // Cleanup test artifacts
  await prisma.crawlRun.deleteMany({
    where: { id: { in: [runId!, failRunId!, staleRun.id, newRunId!] } },
  });

  console.log("============================================================");
  console.log("=== ALL CRAWL HISTORY & CRAWLRUN TESTS PASSED SUCCESSFULLY ===");
  console.log("============================================================\n");
}

runCrawlHistoryTests()
  .catch((err) => {
    console.error("Crawl History Test Error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
