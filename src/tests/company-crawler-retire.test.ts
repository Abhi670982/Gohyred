/**
 * Regression: permanently-invalid board health & retirement.
 *
 * Offline: NO DB writes, NO Redis, NO live network. Verifies the V2 guard
 * that stops permanently dead seeded boards from being attempted forever:
 *   - 404/410 from the provider = "board not found" (permanent) family
 *   - rate limits, 5xx, 403, network errors stay on the bounded backoff path
 *   - a second consecutive 404 retires the board (isEnabled=false)
 *   - REGISTRY_SEED no longer emits greenhouse seeds for ClickHouse, PhonePe,
 *     or Postman (they provably have no public Greenhouse board)
 */
import assert from "assert";
import {
  shouldRetireBoard,
  isPermanentBoardNotFoundErrorMessage,
} from "../lib/company-crawler/board/crawler";
import { planRegistrySeed } from "../lib/company-crawler/board/discovery";
import { companies, type CompanySource } from "../lib/jobs/companySearchUrls";

function runRetireSuite() {
  console.log("============================================================");
  console.log("=== COMPANY CRAWLER BOARD RETIREMENT REGRESSION SUITE (offline) ===");
  console.log("============================================================");

  // ── TEST 1: PERMANENT "NOT FOUND" ERROR FAMILY ───────────────────────────
  console.log("\n[1] isPermanentBoardNotFoundErrorMessage...");
  assert.strictEqual(isPermanentBoardNotFoundErrorMessage("HTTP 404"), true);
  assert.strictEqual(isPermanentBoardNotFoundErrorMessage("HTTP 410"), true);
  assert.strictEqual(isPermanentBoardNotFoundErrorMessage("   HTTP 404   "), true, "tolerates padding");
  assert.strictEqual(isPermanentBoardNotFoundErrorMessage("HTTP 429"), false, "rate limit is transient");
  assert.strictEqual(isPermanentBoardNotFoundErrorMessage("HTTP 500"), false, "5xx is transient");
  assert.strictEqual(isPermanentBoardNotFoundErrorMessage("HTTP 403"), false, "bot-block is transient");
  assert.strictEqual(isPermanentBoardNotFoundErrorMessage("HTTP 400"), false, "4xx but not not-found");
  assert.strictEqual(isPermanentBoardNotFoundErrorMessage("fetch failed: timeout"), false);
  assert.strictEqual(isPermanentBoardNotFoundErrorMessage(null), false);
  assert.strictEqual(isPermanentBoardNotFoundErrorMessage(undefined), false);
  console.log("✅ TEST 1 PASSED: only deterministic board-missing statuses qualify.");

  // ── TEST 2: RETIRE DECISION (bounded confirmation) ────────────────────────
  console.log("\n[2] shouldRetireBoard decision matrix...");
  assert.strictEqual(shouldRetireBoard("FAILED", "HTTP 404", 0), false, "first 404 stays on backoff");
  assert.strictEqual(shouldRetireBoard("FAILED", "HTTP 404", 1), true, "2nd consecutive 404 retires");
  assert.strictEqual(shouldRetireBoard("FAILED", "HTTP 404", 5), true, "already-chronic 404 retires");
  assert.strictEqual(shouldRetireBoard("FAILED", "HTTP 410", 1), true, "410 gones retire too");
  assert.strictEqual(shouldRetireBoard("FAILED", "HTTP 429", 10), false, "rate-limited never retires");
  assert.strictEqual(shouldRetireBoard("FAILED", "HTTP 500", 10), false, "5xx keeps backoff");
  assert.strictEqual(shouldRetireBoard("FAILED", "HTTP 403", 10), false, "bot-block keeps backoff");
  assert.strictEqual(shouldRetireBoard("FAILED", "connect timeout", 10), false, "network error keeps backoff");
  assert.strictEqual(shouldRetireBoard("RATE_LIMITED", "HTTP 429", 0), false, "outcome gate: not FAILED");
  assert.strictEqual(shouldRetireBoard("EMPTY", null, 0), false, "successful empty never retires");
  assert.strictEqual(shouldRetireBoard("FULL_SUCCESS", null, 0), false);
  console.log("✅ TEST 2 PASSED: retire is gated on FAILED + permanent-not-found + confirmation threshold.");

  // ── TEST 3: REGISTRY SEED NO LONGER RE-CREATES THE RETIRED BOARDS ─────────
  console.log("\n[3] REGISTRY_SEED identity guard (real companies registry)...");
  const seeds = planRegistrySeed(companies, new Set());
  const seedKeys = new Set(seeds.map((s) => `${s.provider}:${s.boardId}`));
  assert.ok(!seedKeys.has("greenhouse:clickhouse"), "must not seed greenhouse:clickhouse");
  assert.ok(!seedKeys.has("greenhouse:phonepe"), "must not seed greenhouse:phonepe");
  assert.ok(!seedKeys.has("greenhouse:postman"), "must not seed greenhouse:postman");
  assert.ok(seeds.some((s) => s.provider === "greenhouse" && s.boardId === "stripe"), "healthy greenhouse boards still seed");
  const ghost: CompanySource[] = [
    { id: "clickhouse", company: "ClickHouse", careersUrl: "https://clickhouse.com/company/careers", atsType: "unknown", slug: "clickhouse", country: "IN", enabled: true, priority: "P2", category: "Databases" },
    { id: "phonepe", company: "PhonePe", careersUrl: "https://www.phonepe.com/careers/", atsType: "unknown", slug: "phonepe", country: "IN", enabled: true, priority: "P1", category: "Fintech/India" },
    { id: "postman", company: "Postman", careersUrl: "https://www.postman.com/company/careers/", atsType: "unknown", slug: "postman", country: "IN", enabled: true, priority: "P0", category: "Dev Tools" },
    { id: "stripe", company: "Stripe", careersUrl: "https://stripe.com/jobs", atsType: "greenhouse", slug: "stripe", country: "IN", enabled: true, priority: "P0", category: "Fintech" },
  ];
  const ghostSeeds = planRegistrySeed(ghost, new Set());
  assert.deepStrictEqual(
    ghostSeeds.map((s) => `${s.provider}:${s.boardId}`).sort(),
    ["greenhouse:stripe"],
    "atsType='unknown' companies are excluded; greenhouse identities still seed"
  );
  console.log("✅ TEST 3 PASSED: retired identities cannot be re-seeded; healthy boards unaffected.");

  console.log("\n============================================================");
  console.log("ALL COMPANY CRAWLER BOARD RETIREMENT TESTS PASSED! 🎉");
  console.log("============================================================");
}

runRetireSuite();