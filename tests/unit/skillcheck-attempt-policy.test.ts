/**
 * SkillCheck attempt-policy unit tests — master prompt §24 CASES 1-21.
 * Runs against the PURE evaluator (evaluatePolicyFromRows) so every rule is
 * tested without a database; DB-level race safety is covered by the partial
 * unique index + transparent-resume behavior verified in the dev acceptance
 * script (scripts/skillcheck/attempt-policy-acceptance.mjs).
 */
import { evaluatePolicyFromRows, attemptEndTimestamp, policyErrorStatus } from "../../src/lib/skillcheck/policy";
import type { PolicyAttemptRow, PolicyTestRow } from "../../src/lib/skillcheck/policy";

const NOW = new Date("2026-09-30T12:00:00.000Z").getTime();

function testRow(overrides: Partial<PolicyTestRow> = {}): PolicyTestRow {
  return {
    status: "published",
    max_attempts: 3,
    retake_cooldown_hours: 24,
    certificate_enabled: true,
    leaderboard_enabled: true,
    skill_status: "active",
    ...overrides,
  };
}

function qualRow(overrides: Partial<PolicyAttemptRow> = {}): PolicyAttemptRow {
  // Default: a submitted attempt that ended 1h ago (inside a 24h cooldown).
  return {
    status: "submitted",
    submitted_at: new Date(NOW - 3600_000).toISOString(),
    expires_at: new Date(NOW - 1800_000).toISOString(),
    ...overrides,
  };
}

function evalPolicy(overrides: {
  test?: Partial<PolicyTestRow>;
  attemptsUsed?: number;
  latestQualifying?: PolicyAttemptRow | null;
  activeAttemptId?: string | null;
  globalCertificates?: boolean;
  globalLeaderboard?: boolean;
  nowMs?: number;
}) {
  return evaluatePolicyFromRows({
    test: testRow(overrides.test),
    attemptsUsed: overrides.attemptsUsed ?? 0,
    latestQualifying: overrides.latestQualifying ?? null,
    activeAttemptId: overrides.activeAttemptId ?? null,
    globalCertificates: overrides.globalCertificates ?? true,
    globalLeaderboard: overrides.globalLeaderboard ?? true,
    nowMs: overrides.nowMs ?? NOW,
  });
}

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    failures.push(name);
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function runTests() {
  console.log("CASE 1-3: attempts within limit are allowed");
  // Zero and partial usage with no cooldown block.
  const c1 = evalPolicy({ attemptsUsed: 0 });
  check("CASE 1: attempt 1 allowed (0 used < 3)", c1.retake_allowed && c1.blocked_reason === null);
  const c2 = evalPolicy({
    attemptsUsed: 1,
    latestQualifying: qualRow({ submitted_at: new Date(NOW - 30 * 3600_000).toISOString(), expires_at: new Date(NOW - 29.5 * 3600_000).toISOString() }),
  });
  check("CASE 2: attempt 2 allowed when cooldown elapsed", c2.retake_allowed && c2.attempts_used === 1);
  const c3 = evalPolicy({
    attemptsUsed: 2,
    latestQualifying: qualRow({ submitted_at: new Date(NOW - 30 * 3600_000).toISOString(), expires_at: new Date(NOW - 29.5 * 3600_000).toISOString() }),
  });
  check("CASE 3: attempt 3 allowed when cooldown elapsed", c3.retake_allowed && c3.attempts_used === 2);

  console.log("CASE 4: attempt beyond limit blocked");
  const c4 = evalPolicy({
    attemptsUsed: 3,
    latestQualifying: qualRow({ submitted_at: new Date(NOW - 30 * 3600_000).toISOString(), expires_at: new Date(NOW - 29.5 * 3600_000).toISOString() }),
  });
  check("CASE 4: attempt 4 blocked at limit", c4.blocked_reason === "ATTEMPT_LIMIT_REACHED" && !c4.retake_allowed);
  check("CASE 4: limit payload carries counts", c4.attempts_allowed === 3 && c4.attempts_used === 3 && c4.attempts_remaining === 0);

  console.log("CASE 5-6: cooldown enforcement");
  const c5 = evalPolicy({
    attemptsUsed: 1,
    latestQualifying: qualRow({}),
  });
  check("CASE 5: immediate retake blocked during cooldown", c5.blocked_reason === "COOLDOWN_ACTIVE" && !c5.retake_allowed);
  check("CASE 5: remaining seconds positive", c5.cooldown_remaining_seconds > 0 && c5.cooldown_ends_at !== null);
  const c6 = evalPolicy({
    attemptsUsed: 1,
    latestQualifying: qualRow({ submitted_at: new Date(NOW - 25 * 3600_000).toISOString(), expires_at: new Date(NOW - 24.5 * 3600_000).toISOString() }),
  });
  check("CASE 6: cooldown expiry restores eligibility", c6.retake_allowed && c6.blocked_reason === null && c6.cooldown_active === false);

  console.log("CASE 7: exhausted beats cooldown expiry");
  const c7 = evalPolicy({
    attemptsUsed: 3,
    latestQualifying: qualRow({ submitted_at: new Date(NOW - 48 * 3600_000).toISOString(), expires_at: new Date(NOW - 47.5 * 3600_000).toISOString() }),
  });
  check("CASE 7: exhausted blocks regardless of cooldown", c7.blocked_reason === "ATTEMPT_LIMIT_REACHED" && !c7.retake_allowed);

  console.log("CASE 8-9: double-click / concurrent starts (race semantics)");
  // Two concurrent starts: first insert wins; the unique index makes the second
  // insert fail; the loser resumes the winner (evaluator: active attempt wins).
  const winner = evalPolicy({ attemptsUsed: 0, activeAttemptId: "a-winner" });
  check("CASE 8: active attempt exists → resume wins", winner.has_active_attempt && winner.retake_allowed && winner.blocked_reason === null);
  const concurrent = evalPolicy({ attemptsUsed: 0, activeAttemptId: "a-1" });
  check("CASE 9: second concurrent start sees ACTIVE attempt, not a new one", concurrent.has_active_attempt && concurrent.active_attempt_id === "a-1");
  check("CASE 9: policyErrorStatus maps ACTIVE to 409", policyErrorStatus("ACTIVE_ATTEMPT_EXISTS") === 409);
  check("CASE 9: policyErrorStatus maps limit/cooldown/unavailable to 403", policyErrorStatus("ATTEMPT_LIMIT_REACHED") === 403 && policyErrorStatus("COOLDOWN_ACTIVE") === 403 && policyErrorStatus("TEST_UNAVAILABLE") === 403);

  console.log("CASE 10: refresh resumes active attempt");
  check("CASE 10: resume exposes attempt id for Resume button", winner.active_attempt_id === "a-winner" && !winner.cooldown_active);

  console.log("CASE 11: expired attempts counted + cooldown anchors on expiry");
  const expiredRow = qualRow({ status: "expired", submitted_at: null, expires_at: new Date(NOW - 3600_000).toISOString() });
  const c11 = evalPolicy({ attemptsUsed: 1, latestQualifying: expiredRow });
  check("CASE 11: expired attempt counts toward limit", c11.attempts_used === 1 && c11.blocked_reason === "COOLDOWN_ACTIVE");
  check("CASE 11: expired attempt cooldown anchors on expires_at", attemptEndTimestamp(expiredRow) === new Date(NOW - 3600_000).getTime());
  const submittedRow = qualRow({});
  check("CASE 11: submitted attempt cooldown anchors on submitted_at", attemptEndTimestamp(submittedRow) === new Date(NOW - 3600_000).getTime());

  console.log("CASE 12-13: result/detail pages reflect actual state");
  const c12 = evalPolicy({ attemptsUsed: 2, latestQualifying: qualRow({ submitted_at: new Date(NOW - 30 * 3600_000).toISOString(), expires_at: new Date(NOW - 29.5 * 3600_000).toISOString() }) });
  check("CASE 12: result shows 2/3 used, 1 remaining", c12.attempts_used === 2 && c12.attempts_allowed === 3 && c12.attempts_remaining === 1);
  const c13 = evalPolicy({ attemptsUsed: 1, latestQualifying: qualRow({}) });
  check("CASE 13: detail shows cooldown countdown", c13.cooldown_active && c13.cooldown_remaining_seconds > 0 && c13.cooldown_ends_at === new Date(NOW - 3600_000 + 24 * 3600_000).toISOString());

  console.log("CASE 14-15: admin changes alter behavior without code change");
  const c14 = evalPolicy({ test: { max_attempts: 5 }, attemptsUsed: 3, latestQualifying: qualRow({ submitted_at: new Date(NOW - 30 * 3600_000).toISOString(), expires_at: new Date(NOW - 29.5 * 3600_000).toISOString() }) });
  check("CASE 14: attempts 3→5 unblocks attempt 4", c14.retake_allowed && c14.attempts_allowed === 5 && c14.attempts_remaining === 2);
  const c14b = evalPolicy({ test: { max_attempts: 1 }, attemptsUsed: 1, latestQualifying: qualRow({ submitted_at: new Date(NOW - 30 * 3600_000).toISOString(), expires_at: new Date(NOW - 29.5 * 3600_000).toISOString() }) });
  check("CASE 14b: attempts 3→1 blocks attempt 2", c14b.blocked_reason === "ATTEMPT_LIMIT_REACHED");
  const c15 = evalPolicy({ test: { retake_cooldown_hours: 1 }, attemptsUsed: 1, latestQualifying: qualRow({}) });
  check("CASE 15: cooldown 24h→1h restores eligibility", c15.retake_allowed && c15.retake_cooldown_hours === 1);
  const c15b = evalPolicy({ test: { retake_cooldown_hours: 48 }, attemptsUsed: 1, latestQualifying: qualRow({ submitted_at: new Date(NOW - 47 * 3600_000).toISOString(), expires_at: new Date(NOW - 46.5 * 3600_000).toISOString() }) });
  check("CASE 15b: cooldown 24h→48h keeps block active", c15b.blocked_reason === "COOLDOWN_ACTIVE" && c15b.cooldown_remaining_seconds > 0);

  console.log("CASE 16-17: unpublished / archived tests cannot start");
  const c16 = evalPolicy({ test: { status: "draft" }, attemptsUsed: 0 });
  check("CASE 16: draft test unavailable", !c16.test_available && c16.blocked_reason === "TEST_UNAVAILABLE");
  const c17 = evalPolicy({ test: { status: "archived" }, attemptsUsed: 0 });
  check("CASE 17: archived test unavailable", !c17.test_available && c17.blocked_reason === "TEST_UNAVAILABLE");
  const c17b = evalPolicy({ test: { skill_status: "inactive" }, attemptsUsed: 0 });
  check("CASE 17b: inactive skill unavailable", !c17b.test_available && c17b.blocked_reason === "TEST_UNAVAILABLE");

  console.log("CASE 18-19: certificate global×test combination");
  const c18 = evalPolicy({ test: { certificate_enabled: true }, globalCertificates: false });
  check("CASE 18: cert global OFF + test ON ⇒ NOT eligible", c18.certificate_eligible === false);
  const c18b = evalPolicy({ test: { certificate_enabled: false }, globalCertificates: true });
  check("CASE 18b: cert global ON + test OFF ⇒ NOT eligible", c18b.certificate_eligible === false);
  const c19 = evalPolicy({ test: { certificate_enabled: true }, globalCertificates: true });
  check("CASE 19: cert global ON + test ON ⇒ eligible", c19.certificate_eligible === true);

  console.log("CASE 20-21: leaderboard global×test combination");
  const c20 = evalPolicy({ test: { leaderboard_enabled: true }, globalLeaderboard: false });
  check("CASE 20: leaderboard global OFF + test ON ⇒ NOT eligible", c20.leaderboard_eligible === false);
  const c20b = evalPolicy({ test: { leaderboard_enabled: false }, globalLeaderboard: true });
  check("CASE 20b: leaderboard global ON + test OFF ⇒ NOT eligible", c20b.leaderboard_eligible === false);
  const c21 = evalPolicy({ test: { leaderboard_enabled: true }, globalLeaderboard: true });
  check("CASE 21: leaderboard global ON + test ON ⇒ eligible", c21.leaderboard_eligible === true);

  console.log("\n════════════════════════════════════");
  console.log(`RESULT: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.error("Failures:", failures.join("; "));
    process.exitCode = 1;
  }
}

// No top-level await (tsx run convention): wrap and invoke.
void runTests();
