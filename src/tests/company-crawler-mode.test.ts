/**
 * Regression: Company Careers crawler mode selection + board-mode telemetry.
 *
 * Offline: NO DB writes, NO Redis, NO live network. Verifies the V2
 * default-on contract end to end:
 *   - missing CAREERS_BOARD_CRAWLER_ENABLED → DISCOVERY_BOARD_MODE (V2 default)
 *   - explicit "true"                       → DISCOVERY_BOARD_MODE
 *   - explicit "false"                      → LEGACY_COMPANY_MODE (opt-in)
 *   - V2 mode dispatches to runBoardCrawl and never runSourceSync("careers")
 *   - board-mode telemetry ignores the legacy 90-company configured count and
 *     reports boards as the authoritative scope
 */
import assert from "assert";
import {
  getCareersCrawlerMode,
  isBoardCrawlerEnabled,
  LEGACY_COMPANY_MODE,
  DISCOVERY_BOARD_MODE,
} from "../lib/company-crawler/board/constants";
import {
  resolveCompanyCrawlExecution,
  summarizeCompanyCrawl,
  countEnabledCompanies,
} from "../lib/company-crawler/service";

function withFlag(value: string | undefined, fn: () => void): void {
  const saved = process.env.CAREERS_BOARD_CRAWLER_ENABLED;
  if (value === undefined) delete process.env.CAREERS_BOARD_CRAWLER_ENABLED;
  else process.env.CAREERS_BOARD_CRAWLER_ENABLED = value;
  try {
    fn();
  } finally {
    if (saved !== undefined) process.env.CAREERS_BOARD_CRAWLER_ENABLED = saved;
    else delete process.env.CAREERS_BOARD_CRAWLER_ENABLED;
  }
}

function runModeSuite() {
  console.log("============================================================");
  console.log("=== COMPANY CAREERS CRAWLER MODE REGRESSION SUITE (offline) ===");
  console.log("============================================================");

  // ── TEST 1: MODE SELECTION ───────────────────────────────────────────────
  console.log("\n[1] Mode selection by env flag...");
  withFlag(undefined, () => {
    assert.strictEqual(getCareersCrawlerMode(), DISCOVERY_BOARD_MODE, "missing flag → V2 (default)");
    assert.strictEqual(isBoardCrawlerEnabled(), true);
  });
  withFlag("true", () => {
    assert.strictEqual(getCareersCrawlerMode(), DISCOVERY_BOARD_MODE, "'true' → V2");
    assert.strictEqual(isBoardCrawlerEnabled(), true);
  });
  withFlag("1", () => {
    assert.strictEqual(getCareersCrawlerMode(), DISCOVERY_BOARD_MODE, "'1' → V2");
  });
  withFlag("false", () => {
    assert.strictEqual(getCareersCrawlerMode(), LEGACY_COMPANY_MODE, "'false' → legacy (explicit opt-in)");
    assert.strictEqual(isBoardCrawlerEnabled(), false);
  });
  withFlag("0", () => {
    assert.strictEqual(getCareersCrawlerMode(), LEGACY_COMPANY_MODE, "'0' → legacy (explicit opt-in)");
  });
  withFlag("no", () => {
    assert.strictEqual(getCareersCrawlerMode(), LEGACY_COMPANY_MODE, "'no' → legacy (explicit opt-in)");
  });
  console.log("✅ TEST 1 PASSED: V2 is default; legacy requires explicit opt-in.");

  // ── TEST 2: DISPATCH RESOLUTION ──────────────────────────────────────────
  console.log("\n[2] Dispatch resolver...");
  withFlag(undefined, () => {
    const exec = resolveCompanyCrawlExecution("software engineer");
    assert.strictEqual(exec.mode, DISCOVERY_BOARD_MODE);
    assert.strictEqual(exec.executor, "runBoardCrawl");
    assert.ok(!("keyword" in exec), "board-mode resolver must NOT select runSourceSync");
  });
  withFlag("true", () => {
    const exec = resolveCompanyCrawlExecution("software engineer");
    assert.strictEqual(exec.executor, "runBoardCrawl");
    assert.ok(!("keyword" in exec));
  });
  withFlag("false", () => {
    const exec = resolveCompanyCrawlExecution("software engineer");
    assert.strictEqual(exec.mode, LEGACY_COMPANY_MODE);
    assert.strictEqual(exec.executor, "runSourceSync");
    assert.strictEqual(exec.keyword, "software engineer");
  });
  console.log("✅ TEST 2 PASSED: V2 → runBoardCrawl only; legacy → runSourceSync only.");

  // ── TEST 3: BOARD-MODE TELEMETRY IS BOARD-AUTHORITATIVE ──────────────────
  console.log("\n[3] Board-mode telemetry summary...");
  const boardMetrics = {
    boardsAttempted: 12,
    boardsSuccess: 7,
    boardsEmpty: 2,
    boardsPartial: 1,
    boardsFailed: 2,
    boardsRateLimited: 0,
    boardsUnsupported: 3,
    boardsBackoffSkipped: 1,
    boardsSkippedFresh: 2,
    discoveredBoards: 4,
    discoveredCompanies: 9,
    rawFetched: 145,
    newInserted: 12,
    existingUpdated: 30,
    existingUnchanged: 100,
    duplicatesRemoved: 3,
    rejected: 5,
    closedJobs: 8,
    reconcileSkipped: 1,
    companyRunInfo: {},
  };
  const s = summarizeCompanyCrawl({ success: true, count: 145, metrics: boardMetrics }, DISCOVERY_BOARD_MODE);
  assert.strictEqual(s.mode, DISCOVERY_BOARD_MODE);
  assert.strictEqual(s.isBoardMode, true);
  assert.strictEqual(s.attempted, 12);
  assert.strictEqual(s.success, 7);
  assert.strictEqual(s.empty, 2);
  assert.strictEqual(s.partial, 1);
  assert.strictEqual(s.failed, 2);
  assert.strictEqual(s.totalSources, 12, "board-mode scope = boardsAttempted, NOT the legacy registry count");
  assert.notStrictEqual(s.totalSources, countEnabledCompanies(), "must never report the 90-company configured count");
  assert.strictEqual(s.successfulSources, 9, "successful = boardsSuccess + boardsEmpty");
  assert.strictEqual(s.failedSources, 2, "failed = boardsFailed + boardsRateLimited");
  assert.strictEqual(s.boardsDiscovered, 4);
  assert.strictEqual(s.discoveredCompanies, 9);
  assert.strictEqual(s.rawFetched, 145);
  assert.strictEqual(s.newInserted, 12);
  assert.strictEqual(s.rejected, 5);
  assert.strictEqual(s.closedJobs, 8);
  console.log("✅ TEST 3 PASSED: board metrics are authoritative; registry count is not used.");

  // ── TEST 4: LEGACY-MODE TELEMETRY KEEPS COMPANY VOCABULARY ───────────────
  console.log("\n[4] Legacy-mode telemetry summary...");
  const legacyMetrics = {
    companyAttempted: 81,
    companySuccess: 40,
    companyEmpty: 20,
    companyPartial: 3,
    companyFailed: 18,
    companyBackoffSkipped: 2,
    rawFetched: 300,
    newInserted: 25,
    existingUpdated: 50,
    existingUnchanged: 200,
    duplicatesRemoved: 5,
    rejected: 6,
    companyRunInfo: {},
  };
  const l = summarizeCompanyCrawl({ success: true, count: 300, metrics: legacyMetrics }, LEGACY_COMPANY_MODE);
  assert.strictEqual(l.isBoardMode, false);
  assert.strictEqual(l.attempted, 81);
  assert.strictEqual(l.successfulSources, 60, "legacy successful = companySuccess + companyEmpty");
  assert.strictEqual(l.totalSources, countEnabledCompanies(), "legacy keeps the configured company scope");
  console.log("✅ TEST 4 PASSED: legacy vocabulary preserved for opt-in legacy runs.");

  console.log("\n============================================================");
  console.log("ALL COMPANY CAREERS CRAWLER MODE TESTS PASSED! 🎉");
  console.log("============================================================");
}

runModeSuite();