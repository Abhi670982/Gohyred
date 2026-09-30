/**
 * policy.ts — SINGLE SERVER-SIDE SOURCE OF TRUTH for SkillCheck attempt policy.
 *
 * evaluatePolicyFromRows() is the ONLY place attempt eligibility is decided.
 * getEffectiveTestPolicy(userId, testId) is the DB-backed wrapper the test
 * detail page/API use; startAttempt() feeds it rows it already fetched so a
 * start costs no duplicate test read. Routes never re-implement the rules and
 * the UI renders the resulting EffectivePolicyDTO verbatim.
 *
 * Semantics (from the existing product model, not invented):
 *  - "Attempts allowed" = maximum QUALIFYING attempts per (user, test).
 *    A qualifying attempt reached a terminal scored state: "submitted" or
 *    "expired". ("in_progress" is resumable and governed by the active-attempt
 *    rule; "abandoned" is never written by any code path, so never counted.)
 *  - "Retake cooldown" is measured from the LATEST qualifying attempt's
 *    effective end: submitted_at when submitted, else expires_at (a late
 *    auto-finalization must not extend the cooldown). The partial unique index
 *    uq_skillcheck_attempts_active makes attempts strictly sequential, so the
 *    latest started qualifying attempt is also the latest finished one.
 */

import { getGovServiceClient } from "@/lib/gov-supabase";
import type { EffectivePolicyDTO } from "./types";

/** Statuses that consume one unit of the attempt limit. */
export const QUALIFYING_STATUSES = ["submitted", "expired"] as const;

export interface AttemptPolicyErrorBody {
  allowed: false;
  reason:
    | "ATTEMPT_LIMIT_REACHED"
    | "COOLDOWN_ACTIVE"
    | "ACTIVE_ATTEMPT_EXISTS"
    | "TEST_UNAVAILABLE"
    | "UNAUTHORIZED";
  message: string;
  attemptsAllowed?: number;
  attemptsUsed?: number;
  availableAt?: string;
  remainingSeconds?: number;
}

/**
 * Structured, machine-readable policy block. Route handlers translate this to
 * HTTP (403/409) — no raw DB errors ever reach the client.
 */
export class AttemptPolicyError extends Error {
  constructor(public body: AttemptPolicyErrorBody) {
    super(body.message);
  }
}

export interface PolicyTestRow {
  status: string;
  max_attempts: number;
  retake_cooldown_hours: number;
  certificate_enabled: boolean;
  leaderboard_enabled: boolean;
  skill_status: string;
}

export interface PolicyAttemptRow {
  status: string;
  submitted_at: string | null;
  expires_at: string;
}

/** Effective end timestamp of a qualifying attempt row (cooldown anchor). */
export function attemptEndTimestamp(row: PolicyAttemptRow): number {
  if (row.status === "submitted" && row.submitted_at) {
    return new Date(row.submitted_at).getTime();
  }
  return new Date(row.expires_at).getTime();
}

/**
 * Pure decision core — fully unit-testable without a database.
 * Every caller (detail API, start API) feeds rows through THIS function, so
 * displayed policy and enforced policy can never diverge.
 *
 * attemptsUsed     = exact count of qualifying attempts (submitted + expired)
 * latestQualifying = newest qualifying attempt by started_at (cooldown anchor)
 */
export function evaluatePolicyFromRows(input: {
  test: PolicyTestRow | null;
  attemptsUsed: number;
  latestQualifying: PolicyAttemptRow | null;
  activeAttemptId: string | null;
  globalCertificates: boolean;
  globalLeaderboard: boolean;
  nowMs: number;
}): EffectivePolicyDTO {
  const {
    test,
    attemptsUsed,
    latestQualifying,
    activeAttemptId,
    globalCertificates,
    globalLeaderboard,
    nowMs,
  } = input;

  const testAvailable =
    !!test && test.status === "published" && (test.skill_status || "active") === "active";
  const attemptsAllowed = Math.max(0, Number(test?.max_attempts ?? 0));
  const hasActiveAttempt = activeAttemptId !== null;

  // Cooldown anchors on the newest qualifying attempt's effective END, plus
  // the configured cooldown duration. (attemptEndTimestamp is the attempt's
  // own end; eligibility resumes at end + retake_cooldown_hours.)
  const cooldownEndMs: number | null =
    latestQualifying !== null
      ? attemptEndTimestamp(latestQualifying) +
        Math.max(0, Number(test?.retake_cooldown_hours ?? 0)) * 3600_000
      : null;
  const cooldownActive =
    cooldownEndMs !== null && Number.isFinite(cooldownEndMs) && cooldownEndMs > nowMs;

  let blocked_reason: EffectivePolicyDTO["blocked_reason"] = null;
  if (!testAvailable) blocked_reason = "TEST_UNAVAILABLE";
  else if (hasActiveAttempt) blocked_reason = null; // resume wins over everything
  else if (attemptsUsed >= attemptsAllowed) blocked_reason = "ATTEMPT_LIMIT_REACHED";
  else if (cooldownActive) blocked_reason = "COOLDOWN_ACTIVE";

  return {
    test_available: testAvailable,
    attempts_allowed: attemptsAllowed,
    attempts_used: attemptsUsed,
    attempts_remaining: Math.max(0, attemptsAllowed - attemptsUsed),
    has_active_attempt: hasActiveAttempt,
    active_attempt_id: activeAttemptId,
    cooldown_active: cooldownActive,
    cooldown_ends_at:
      cooldownActive && cooldownEndMs !== null ? new Date(cooldownEndMs).toISOString() : null,
    cooldown_remaining_seconds: cooldownActive
      ? Math.max(0, Math.ceil(((cooldownEndMs as number) - nowMs) / 1000))
      : 0,
    retake_allowed: blocked_reason === null,
    blocked_reason,
    // Global × per-test combination: global OFF ⇒ NOT eligible (§18).
    certificate_eligible: Boolean(test?.certificate_enabled) && globalCertificates,
    leaderboard_eligible: Boolean(test?.leaderboard_enabled) && globalLeaderboard,
    retake_cooldown_hours: Math.max(0, Number(test?.retake_cooldown_hours ?? 0)),
  };
}

/**
 * DB-backed policy evaluation for ONE user/test pair (test detail pages/API).
 * Bounded: 1 test read + 1 settings read + 3 indexed attempt reads. No scans.
 */
export async function getEffectiveTestPolicy(
  userId: string | null,
  testId: string
): Promise<EffectivePolicyDTO> {
  const sb = getGovServiceClient();

  const [{ data: test }, { data: settings }] = await Promise.all([
    sb
      .from("skillcheck_tests")
      .select(
        `id, slug, title, status, max_attempts, retake_cooldown_hours,
         certificate_enabled, leaderboard_enabled,
         skill:skillcheck_skills!inner ( status )`
      )
      .eq("id", testId)
      .maybeSingle(),
    sb
      .from("skillcheck_settings")
      .select("certificates_enabled, leaderboard_enabled")
      .eq("id", "global")
      .maybeSingle(),
  ]);

  const t = test as any;
  let attemptsUsed = 0;
  let latestQualifying: PolicyAttemptRow | null = null;
  let activeAttemptId: string | null = null;

  if (userId && t) {
    const [{ count }, { data: latest }, { data: active }] = await Promise.all([
      sb
        .from("skillcheck_attempts")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("test_id", testId)
        .in("status", [...QUALIFYING_STATUSES]),
      sb
        .from("skillcheck_attempts")
        .select("status, submitted_at, expires_at")
        .eq("user_id", userId)
        .eq("test_id", testId)
        .in("status", [...QUALIFYING_STATUSES])
        .order("started_at", { ascending: false })
        .limit(1),
      sb
        .from("skillcheck_attempts")
        .select("id")
        .eq("user_id", userId)
        .eq("test_id", testId)
        .eq("status", "in_progress")
        .limit(1),
    ]);
    attemptsUsed = count ?? 0;
    latestQualifying = (latest ?? [])[0] ?? null;
    activeAttemptId = (active ?? [])[0]?.id ?? null;
  }

  return evaluatePolicyFromRows({
    test: t
      ? {
          status: t.status,
          max_attempts: Number(t.max_attempts),
          retake_cooldown_hours: Number(t.retake_cooldown_hours),
          certificate_enabled: Boolean(t.certificate_enabled),
          leaderboard_enabled: Boolean(t.leaderboard_enabled),
          skill_status: t.skill?.status ?? "active",
        }
      : null,
    attemptsUsed,
    latestQualifying,
    activeAttemptId,
    globalCertificates: settings?.certificates_enabled !== false,
    globalLeaderboard: settings?.leaderboard_enabled !== false,
    nowMs: Date.now(),
  });
}

/** Map a policy block reason to the HTTP status the route should return. */
export function policyErrorStatus(reason: AttemptPolicyErrorBody["reason"]): number {
  switch (reason) {
    case "ACTIVE_ATTEMPT_EXISTS":
      return 409;
    case "UNAUTHORIZED":
      return 401;
    default:
      // ATTEMPT_LIMIT_REACHED / COOLDOWN_ACTIVE / TEST_UNAVAILABLE
      return 403;
  }
}
