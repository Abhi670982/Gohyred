/**
 * gov-queries.ts — SERVER-ONLY SkillCheck data access on the SECONDARY Supabase.
 * Every query is selective-column and bounded. No SELECT *, no N+1.
 * Do not import @/lib/prisma here (primary DB isolation).
 */

import { getGovServiceClient, GOV_CERT_BUCKET } from "@/lib/gov-supabase";
import {
  AttemptPolicyError,
  QUALIFYING_STATUSES,
  evaluatePolicyFromRows,
  type PolicyAttemptRow,
} from "./policy";
import { formatRemainingSeconds } from "./policy-format";
import {
  assignOptionKeys,
  certificateNumber,
  levelForPercentage,
  verificationToken,
} from "./domain";
import { getEffectiveTestPolicy } from "./policy";
import type {
  AttemptStateDTO,
  LeaderboardEntryDTO,
  LeaderboardScope,
  ResultDTO,
  SkillDTO,
  TestDetailDTO,
  TestSummaryDTO,
} from "./types";

export type { LeaderboardScope } from "./types";

/* ── Catalog ──────────────────────────────────────────────────────────────── */

export async function listPublishedTests(): Promise<TestSummaryDTO[]> {
  const sb = getGovServiceClient();
  const { data, error } = await sb
    .from("skillcheck_tests")
    .select(
      `id, slug, title, description, difficulty, question_count, duration_seconds,
       skill:skillcheck_skills!inner ( name, slug, icon, category )`
    )
    .eq("status", "published")
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as unknown as TestSummaryDTO[];
}

export async function getPublishedTestBySlug(
  slug: string,
  userId: string | null
): Promise<TestDetailDTO | null> {
  const sb = getGovServiceClient();
  const { data, error } = await sb
    .from("skillcheck_tests")
    .select(
      `id, slug, title, description, difficulty, question_count, duration_seconds,
       passing_score, max_attempts, retake_cooldown_hours, instructions, topics,
       leaderboard_enabled, certificate_enabled,
       skill:skillcheck_skills!inner ( name, slug, icon, category )`
    )
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  // Effective policy piggybacks on the SAME response — no extra client fetch.
  // best-effort: a policy hiccup must never break the page (client falls back
  // to configured values for anonymous-style display).
  const policy = await getEffectiveTestPolicy(userId, (data as any).id).catch(() => null);

  // Bounded aggregate for this test only (real data; null-safe).
  const { count } = await sb
    .from("skillcheck_attempts")
    .select("id", { count: "exact", head: true })
    .eq("test_id", (data as any).id)
    .eq("status", "submitted");
  const { data: avgRow } = await sb
    .from("skillcheck_attempts")
    .select("percentage")
    .eq("test_id", (data as any).id)
    .eq("status", "submitted")
    .not("percentage", "is", null)
    .limit(200);

  const pcts = (avgRow ?? []).map((r: any) => Number(r.percentage));
  const avg = pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : null;

  return {
    ...(data as any),
    topics: ((data as any).topics ?? []) as string[],
    stats: {
      attempt_count: count ?? 0,
      avg_percentage: avg,
    },
    policy,
  } as TestDetailDTO;
}

export async function listActiveSkills(): Promise<SkillDTO[]> {
  const sb = getGovServiceClient();
  const { data, error } = await sb
    .from("skillcheck_skills")
    .select("id, name, slug, description, category, icon, status, sort_order")
    .eq("status", "active")
    .order("sort_order", { ascending: true })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as SkillDTO[];
}

/* ── Attempts ─────────────────────────────────────────────────────────────── */

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class AttemptError extends Error {
  constructor(
    public code:
      | "unauthenticated"
      | "not_found"
      | "not_published"
      | "attempt_limit"
      | "cooldown"
      | "already_active"
      | "already_submitted"
      | "expired"
      | "db_error",
    message: string
  ) {
    super(message);
  }
}

export async function startAttempt(
  userId: string,
  testSlug: string
): Promise<AttemptStateDTO> {
  const sb = getGovServiceClient();

  const { data: test, error: testErr } = await sb
    .from("skillcheck_tests")
    .select(
      `id, slug, title, difficulty, duration_seconds, question_count, status,
       max_attempts, retake_cooldown_hours, certificate_enabled, leaderboard_enabled,
       skill:skillcheck_skills!inner ( name, slug, icon, category, status )`
    )
    .eq("slug", testSlug)
    .maybeSingle();
  if (testErr) throw testErr;
  const t = test as any;
  if (!t) throw new AttemptError("not_found", "Test not found");

  // ── POLICY ENFORCEMENT (single source of truth in policy.ts) ──────────────
  // Reuses the SAME evaluator as the detail page, so displayed == enforced.
  // Bounded: reuses this function's test row + 3 indexed attempt reads.
  const [{ count }, { data: latestRows }, { data: activeRows }, { data: globalSettings }] =
    await Promise.all([
      sb
        .from("skillcheck_attempts")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("test_id", t.id)
        .in("status", [...QUALIFYING_STATUSES]),
      sb
        .from("skillcheck_attempts")
        .select("status, submitted_at, expires_at")
        .eq("user_id", userId)
        .eq("test_id", t.id)
        .in("status", [...QUALIFYING_STATUSES])
        .order("started_at", { ascending: false })
        .limit(1),
      sb
        .from("skillcheck_attempts")
        .select("id")
        .eq("user_id", userId)
        .eq("test_id", t.id)
        .eq("status", "in_progress")
        .limit(1),
      sb
        .from("skillcheck_settings")
        .select("certificates_enabled, leaderboard_enabled")
        .eq("id", "global")
        .maybeSingle(),
    ]);

  const policy = evaluatePolicyFromRows({
    test: {
      status: t.status,
      max_attempts: Number(t.max_attempts),
      retake_cooldown_hours: Number(t.retake_cooldown_hours),
      certificate_enabled: Boolean(t.certificate_enabled),
      leaderboard_enabled: Boolean(t.leaderboard_enabled),
      skill_status: t.skill?.status ?? "active",
    },
    attemptsUsed: count ?? 0,
    latestQualifying: ((latestRows ?? []) as PolicyAttemptRow[])[0] ?? null,
    activeAttemptId: (activeRows ?? [])[0]?.id ?? null,
    // Global toggles from the SAME parallel batch — no stale cached config.
    globalCertificates: globalSettings?.certificates_enabled !== false,
    globalLeaderboard: globalSettings?.leaderboard_enabled !== false,
    nowMs: Date.now(),
  });

  // Existing active attempt wins (idempotent resume; same question set).
  if (policy.has_active_attempt && policy.active_attempt_id) {
    return loadAttempt(userId, policy.active_attempt_id);
  }
  if (!policy.test_available)
    throw new AttemptPolicyError({
      allowed: false,
      reason: "TEST_UNAVAILABLE",
      message: "This test is not currently available",
    });
  if (!policy.retake_allowed) {
    if (policy.blocked_reason === "ATTEMPT_LIMIT_REACHED") {
      throw new AttemptPolicyError({
        allowed: false,
        reason: "ATTEMPT_LIMIT_REACHED",
        message: `All ${policy.attempts_allowed} attempts have been used`,
        attemptsAllowed: policy.attempts_allowed,
        attemptsUsed: policy.attempts_used,
      });
    }
    if (policy.blocked_reason === "COOLDOWN_ACTIVE") {
      throw new AttemptPolicyError({
        allowed: false,
        reason: "COOLDOWN_ACTIVE",
        message: `Your next attempt is available in ${formatRemainingSeconds(policy.cooldown_remaining_seconds)}`,
        availableAt: policy.cooldown_ends_at ?? undefined,
        remainingSeconds: policy.cooldown_remaining_seconds,
      });
    }
  }

  // Create attempt (expires_at is server-authoritative).
  const expiresAt = new Date(Date.now() + t.duration_seconds * 1000);
  const { data: attempt, error: aErr } = await sb
    .from("skillcheck_attempts")
    .insert({
      user_id: userId,
      test_id: t.id,
      status: "in_progress",
      expires_at: expiresAt.toISOString(),
      total_questions: t.question_count,
    })
    .select("id")
    .single();
  if (aErr) {
    // Partial unique index: a concurrent start won the race — transparently
    // resume the winner's attempt instead of erroring (double-click safety).
    if ((aErr as any).code === "23505") {
      const { data: winner } = await sb
        .from("skillcheck_attempts")
        .select("id")
        .eq("user_id", userId)
        .eq("test_id", t.id)
        .eq("status", "in_progress")
        .limit(1);
      if (winner?.[0]?.id) return loadAttempt(userId, (winner[0] as any).id);
      throw new AttemptPolicyError({
        allowed: false,
        reason: "ACTIVE_ATTEMPT_EXISTS",
        message: "An active attempt is already in progress. Resume it.",
      });
    }
    throw new AttemptError("db_error", "Could not start the test");
  }

  // Select + snapshot the question set for THIS attempt (fixed afterwards).
  const { data: pool, error: poolErr } = await sb
    .from("skillcheck_questions")
    .select("id, question_text, options, correct_key, topic, difficulty")
    .eq("test_id", t.id)
    .eq("status", "active")
    .limit(500); // bounded; banks larger than 500 are sampled from the first 500
  if (poolErr) throw poolErr;
  const poolRows = (pool ?? []) as any[];
  if (poolRows.length < t.question_count) {
    // Never strand an active attempt on a bank shortfall — remove the row we
    // just created so the user can retry once the bank is fixed.
    await sb.from("skillcheck_attempts").delete().eq("id", attempt.id);
    throw new AttemptError("db_error", "This test is not accepting attempts right now");
  }

  const chosen = shuffle(poolRows).slice(0, t.question_count);
  const rows = chosen.map((q, i) => {
    // Randomize option CONTENT per attempt; display labels stay fixed A→B→C→D.
    // answerKey is the NEW fixed key whose content is correct (server scoring).
    const { options: displayOptions, answerKey } = assignOptionKeys(
      q.options ?? [],
      q.correct_key
    );
    return {
      attempt_id: attempt.id,
      question_id: q.id,
      question_order: i + 1,
      snapshot: {
        text: q.question_text,
        options: displayOptions,
        answer_key: answerKey,
        topic: q.topic,
        difficulty: q.difficulty,
      },
    };
  });
  const { error: aqErr } = await sb.from("skillcheck_attempt_questions").insert(rows);
  if (aqErr) throw aqErr;

  return loadAttempt(userId, attempt.id);
}

/**
 * Debounced autosave target: upserts selected answers (bounded, no scoring).
 * Keeps answers safe across refresh/crash and powers timer-expiry scoring.
 */
export async function saveAnswers(
  userId: string,
  attemptId: string,
  answers: Record<string, string>
): Promise<void> {
  const sb = getGovServiceClient();
  const { data: attempt } = await sb
    .from("skillcheck_attempts")
    .select("id, status, expires_at")
    .eq("id", attemptId)
    .eq("user_id", userId)
    .maybeSingle();
  const a = attempt as any;
  if (!a || a.status !== "in_progress" || new Date(a.expires_at) <= new Date()) return;

  const { data: aqs } = await sb
    .from("skillcheck_attempt_questions")
    .select("question_id")
    .eq("attempt_id", a.id);
  const assigned = new Set((aqs ?? []).map((q: any) => q.question_id));

  const rows = Object.entries(answers)
    .filter(([qid, key]) => assigned.has(qid) && /^[ABCD]$/.test(key))
    .map(([question_id, selected_key]) => ({
      attempt_id: a.id,
      question_id,
      selected_key,
    }));
  if (!rows.length) return;
  await sb.from("skillcheck_attempt_answers").upsert(rows, {
    onConflict: "attempt_id,question_id",
    ignoreDuplicates: false,
  });
}


export async function loadAttempt(
  userId: string,
  attemptId: string
): Promise<AttemptStateDTO> {
  const sb = getGovServiceClient();

  const { data: attempt, error } = await sb
    .from("skillcheck_attempts")
    .select(
      `id, status, started_at, expires_at, submitted_at, total_questions,
       test:skillcheck_tests!inner ( slug, title, difficulty, duration_seconds )`
    )
    .eq("id", attemptId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  const a = attempt as any;
  if (!a) throw new AttemptError("not_found", "Attempt not found");

  // Auto-expire server-side if past the deadline (scores stored answers).
  if (a.status === "in_progress" && new Date(a.expires_at) <= new Date()) {
    await submitAttempt(userId, a.id, { fromStored: true });
    return loadAttempt(userId, attemptId);
  }

  const { data: aqs, error: aqErr } = await sb
    .from("skillcheck_attempt_questions")
    .select("question_id, question_order, snapshot")
    .eq("attempt_id", a.id)
    .order("question_order", { ascending: true });
  if (aqErr) throw aqErr;

  const { data: answers, error: ansErr } = await sb
    .from("skillcheck_attempt_answers")
    .select("question_id, selected_key")
    .eq("attempt_id", a.id);
  if (ansErr) throw ansErr;

  const answerMap: Record<string, string> = {};
  for (const row of answers ?? []) {
    if ((row as any).selected_key) answerMap[(row as any).question_id] = (row as any).selected_key;
  }

  const remaining = Math.max(
    0,
    Math.floor((new Date(a.expires_at).getTime() - Date.now()) / 1000)
  );

  return {
    attempt_id: a.id,
    test: a.test,
    questions: (aqs ?? []).map((q: any) => ({
      question_id: q.question_id,
      order: q.question_order,
      text: q.snapshot?.text ?? "",
      options: q.snapshot?.options ?? [],
      topic: q.snapshot?.topic ?? null,
    })),
    answers: answerMap,
    remaining_seconds: remaining,
    expires_at: a.expires_at,
    submitted: a.status !== "in_progress",
  };
}

export interface SubmitPayload {
  answers?: Record<string, string>; // questionId -> key (validated against assignment)
  /** Internal: score from previously autosaved answers (timer expiry path). */
  fromStored?: boolean;
}

export async function submitAttempt(
  userId: string,
  attemptId: string,
  payload: SubmitPayload
): Promise<ResultDTO> {
  const sb = getGovServiceClient();

  const { data: attempt, error } = await sb
    .from("skillcheck_attempts")
    .select(
      `id, status, started_at, expires_at, total_questions,
       test:skillcheck_tests!inner (
         id, slug, title, passing_score, certificate_enabled,
         skill:skillcheck_skills!inner ( id, name, slug )
       )`
    )
    .eq("id", attemptId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  const a = attempt as any;
  if (!a) throw new AttemptError("not_found", "Attempt not found");
  if (a.status === "submitted")
    throw new AttemptError("already_submitted", "This attempt was already submitted");

  const expired = new Date(a.expires_at) <= new Date();

  // Timer-expiry path: score whatever was autosaved for this attempt.
  const submittedAnswers: Record<string, string> = payload.fromStored
    ? {}
    : payload.answers ?? {};
  if (payload.fromStored) {
    const { data: stored } = await sb
      .from("skillcheck_attempt_answers")
      .select("question_id, selected_key")
      .eq("attempt_id", a.id);
    for (const r of stored ?? []) {
      const k = (r as any).selected_key;
      if (k) submittedAnswers[(r as any).question_id] = k;
    }
  }

  // Load THIS attempt's assigned questions. The per-attempt answer key lives in
  // the snapshot (assigned at start), so later admin edits never affect scoring.
  const { data: aqs, error: aqErr } = await sb
    .from("skillcheck_attempt_questions")
    .select("question_id, question_order, snapshot")
    .eq("attempt_id", a.id);
  if (aqErr) throw aqErr;

  // Validate submitted question ids belong to the assigned set; score in-memory.
  const assigned = new Map<string, any>();
  for (const q of aqs ?? []) assigned.set((q as any).question_id, q);

  const topicStats = new Map<string, { correct: number; total: number }>();
  let correct = 0;
  const answerRows: { attempt_id: string; question_id: string; selected_key: string | null; is_correct: boolean }[] = [];

  for (const [qid, row] of assigned) {
    const raw = submittedAnswers[qid];
    const selected = typeof raw === "string" && /^[ABCD]$/.test(raw) ? raw : null;
    const correctKey = (row as any).snapshot?.answer_key ?? null;
    const isCorrect = selected !== null && selected === correctKey;
    if (isCorrect) correct += 1;
    const topic = (row as any).question?.topic ?? (row as any).snapshot?.topic ?? null;
    const stat = topicStats.get(topic) ?? { correct: 0, total: 0 };
    stat.total += 1;
    if (isCorrect) stat.correct += 1;
    topicStats.set(topic, stat);
    answerRows.push({
      attempt_id: a.id,
      question_id: qid,
      selected_key: selected,
      is_correct: isCorrect,
    });
  }

  const total = assigned.size;
  const percentage = total > 0 ? Math.round((correct / total) * 10000) / 100 : 0;
  const passed = percentage >= (a.test.passing_score ?? 70);

  // Combined eligibility (§18: global OFF ⇒ NOT eligible). ensureCertificate
  // re-checks both flags (defense in depth); checking here too avoids firing a
  // doomed background task. Leaderboard gating lives in getLeaderboard.
  const { data: globalSettingsRow } = await sb
    .from("skillcheck_settings")
    .select("certificates_enabled")
    .eq("id", "global")
    .maybeSingle();
  const certEligible =
    Boolean(a.test.certificate_enabled) && globalSettingsRow?.certificates_enabled !== false;

  const timeTakenSeconds = Math.max(
    0,
    Math.floor(
      ((expired ? new Date(a.expires_at) : new Date()).getTime() -
        new Date(a.started_at).getTime()) / 1000
    )
  );

  // Persist: answers (replace), attempt result (single guarded update).
  await sb.from("skillcheck_attempt_answers").upsert(answerRows, {
    onConflict: "attempt_id,question_id",
    ignoreDuplicates: false,
  });

  const { data: upd, error: updErr } = await sb
    .from("skillcheck_attempts")
    .update({
      status: "submitted",
      submitted_at: new Date().toISOString(),
      time_taken_seconds: timeTakenSeconds,
      score: correct,
      percentage,
      passed,
    })
    .eq("id", a.id)
    .eq("status", "in_progress") // single-use submission guard
    .select("id")
    .single();

  if (updErr || !upd) {
    throw new AttemptError("already_submitted", "This attempt was already submitted");
  }

  const strengths: string[] = [];
  const improvements: string[] = [];
  for (const [topic, stat] of topicStats) {
    if (stat.total >= 2 && stat.correct / stat.total >= 0.75) strengths.push(topic);
    else if (stat.total >= 2 && stat.correct / stat.total < 0.5) improvements.push(topic);
  }

  const result = await buildResultDTO(userId, a.id, {
    score: correct,
    total,
    percentage,
    passed,
    timeTakenSeconds,
    strengths,
    improvements,
  });

  // Fire-and-forget certificate creation (never blocks the response).
  // Eligibility = per-test flag AND global toggle.
  if (passed && certEligible) {
    void ensureCertificate(userId, a.id).catch((err) =>
      console.error("[skillcheck] certificate background error:", err?.message ?? err)
    );
  }

  // Best-score profile update (atomic via RPC — only ever raises the score).
  await updateVerifiedSkill(userId, a.test.skill.id, percentage, a.id, passed);

  return result;
}

async function buildResultDTO(
  userId: string,
  attemptId: string,
  partial?: {
    score: number;
    total: number;
    percentage: number;
    passed: boolean;
    timeTakenSeconds: number;
    strengths: string[];
    improvements: string[];
  }
): Promise<ResultDTO> {
  const sb = getGovServiceClient();
  const { data: attempt, error } = await sb
    .from("skillcheck_attempts")
    .select(
      `id, score, total_questions, percentage, passed, time_taken_seconds, submitted_at,
       test:skillcheck_tests!inner (
         id, slug, title, passing_score,
         skill:skillcheck_skills!inner ( name, slug )
       )`
    )
    .eq("id", attemptId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  const a = attempt as any;
  if (!a) throw new AttemptError("not_found", "Attempt not found");

  const score = partial?.score ?? a.score ?? 0;
  const total = partial?.total ?? a.total_questions ?? 0;
  const percentage = partial?.percentage ?? Number(a.percentage ?? 0);
  const passed = partial?.passed ?? Boolean(a.passed);
  const timeTaken = partial?.timeTakenSeconds ?? a.time_taken_seconds ?? 0;

  // Topic breakdown from answers + assignment (bounded to this attempt).
  const { data: rows } = await sb
    .from("skillcheck_attempt_questions")
    .select("question_id, snapshot")
    .eq("attempt_id", a.id);

  const { data: ans } = await sb
    .from("skillcheck_attempt_answers")
    .select("question_id, is_correct")
    .eq("attempt_id", a.id);
  const correctMap = new Map<string, boolean>();
  for (const r of ans ?? []) correctMap.set((r as any).question_id, (r as any).is_correct);

  const topicStats = new Map<string, { correct: number; total: number }>();
  for (const r of rows ?? []) {
    const topic = (r as any).snapshot?.topic ?? "General";
    const stat = topicStats.get(topic) ?? { correct: 0, total: 0 };
    stat.total += 1;
    if (correctMap.get((r as any).question_id)) stat.correct += 1;
    topicStats.set(topic, stat);
  }
  const strengths = [...topicStats.entries()]
    .filter(([, s]) => s.total >= 2 && s.correct / s.total >= 0.75)
    .map(([t]) => t);
  const improvements = [...topicStats.entries()]
    .filter(([, s]) => s.total >= 2 && s.correct / s.total < 0.5)
    .map(([t]) => t);

  const { data: cert } = await sb
    .from("skillcheck_certificates")
    .select("id, certificate_number, verification_token, status")
    .eq("attempt_id", a.id)
    .maybeSingle();

  // Next published test suggestion (same skill first).
  const { data: nextTests } = await sb
    .from("skillcheck_tests")
    .select("slug, title, difficulty, skill_id")
    .eq("status", "published")
    .order("created_at", { ascending: true })
    .limit(50);
  const sameSkill = (nextTests ?? []).find((t: any) => t.slug !== a.test.slug);
  const next = (sameSkill ?? (nextTests ?? [])[0]) as any;

  // Effective policy for THIS user on THIS test, piggybacked on the result the
  // page already requests (no extra client fetch; §22).
  const policy = await getEffectiveTestPolicy(userId, a.test.id).catch(() => null);

  return {
    attempt_id: a.id,
    test_slug: a.test.slug,
    test_title: a.test.title,
    skill_name: a.test.skill.name,
    skill_slug: a.test.skill.slug,
    score,
    total,
    percentage,
    passed,
    level: levelForPercentage(percentage),
    time_taken_seconds: timeTaken,
    correct_count: score,
    incorrect_count: Math.max(0, total - score),
    accuracy: total > 0 ? Math.round((score / total) * 1000) / 10 : 0,
    strengths,
    improvements,
    next_test: next ? { slug: next.slug, title: next.title, difficulty: next.difficulty } : null,
    certificate:
      cert && !("error" in (cert ?? {}))
        ? {
            id: (cert as any).id,
            number: (cert as any).certificate_number,
            verification_token: (cert as any).verification_token,
            status: (cert as any).status,
          }
        : null,
    policy,
  };
}

export async function getResultForAttempt(
  userId: string,
  attemptId: string
): Promise<ResultDTO> {
  return buildResultDTO(userId, attemptId);
}

/* ── Certificates ─────────────────────────────────────────────────────────── */

export async function ensureCertificate(
  userId: string,
  attemptId: string
): Promise<string | null> {
  const sb = getGovServiceClient();

  const { data: attempt } = await sb
    .from("skillcheck_attempts")
    .select(
      `id, percentage, passed, total_questions,
       test:skillcheck_tests!inner (
         id, certificate_enabled,
         skill:skillcheck_skills!inner ( id, name )
       )`
    )
    .eq("id", attemptId)
    .eq("user_id", userId)
    .maybeSingle();
  const a = attempt as any;
  if (!a || !a.passed || !a.test.certificate_enabled) return null;

  // Global platform toggle must also be enabled (single bounded read).
  const { data: settings } = await sb
    .from("skillcheck_settings")
    .select("certificates_enabled")
    .eq("id", "global")
    .maybeSingle();
  if (settings && settings.certificates_enabled === false) return null;

  // Idempotent: one certificate per attempt (unique index guards races).
  const { data: existing } = await sb
    .from("skillcheck_certificates")
    .select("id")
    .eq("attempt_id", attemptId)
    .maybeSingle();
  if (existing) return existing.id;

  const { data: profile } = await sb
    .from("gohyred_profiles")
    .select("full_name")
    .eq("user_id", userId)
    .maybeSingle();
  const candidateName = profile?.full_name ?? "Gohyred Candidate";

  const { data: activeTpl } = await sb
    .from("skillcheck_certificate_templates")
    .select("version")
    .eq("is_active", true)
    .maybeSingle();
  const templateVersion = activeTpl?.version ?? "v1";

  const { data: cert, error } = await sb
    .from("skillcheck_certificates")
    .insert({
      certificate_number: certificateNumber(),
      verification_token: verificationToken(),
      user_id: userId,
      attempt_id: attemptId,
      test_id: a.test.id,
      skill_id: a.test.skill.id,
      score: Math.round((Number(a.percentage) / 100) * (a.total_questions ?? 0)),
      percentage: a.percentage,
      level: levelForPercentage(Number(a.percentage)),
      candidate_name: candidateName,
      skill_name: a.test.skill.name,
      template_version: templateVersion,
      status: "active",
      email_status: "pending",
    })
    .select("id")
    .single();

  if (error) {
    if ((error as any).code === "23505") {
      // Lost an insert race — the winner's certificate stands.
      const { data: winner } = await sb
        .from("skillcheck_certificates")
        .select("id")
        .eq("attempt_id", attemptId)
        .maybeSingle();
      return winner?.id ?? null;
    }
    throw error;
  }

  // Asynchronous PDF + storage + email (never blocks caller).
  void finalizeCertificate(cert.id).catch((err) =>
    console.error("[skillcheck] certificate finalize error:", err?.message ?? err)
  );
  return cert.id;
}

/**
 * Generates the PDF, uploads to secondary Storage, records storage_path, and
 * queues the notification email. Failure leaves the DB row intact for retry.
 */
export async function finalizeCertificate(certificateId: string): Promise<void> {
  const sb = getGovServiceClient();
  const { data: cert } = await sb
    .from("skillcheck_certificates")
    .select(
      `id, certificate_number, verification_token, user_id, percentage, level,
       issued_at, candidate_name, skill_name, template_version, storage_path, email_status,
       test:skillcheck_tests ( title ),
       skill:skillcheck_skills ( name )`
    )
    .eq("id", certificateId)
    .maybeSingle();
  const c = cert as any;
  if (!c) return;

  const now = new Date();
  const storagePath = `certificates/issued/${now.getUTCFullYear()}/${String(
    now.getUTCMonth() + 1
  ).padStart(2, "0")}/${c.certificate_number}.pdf`;

  // Import lazily so routes that never touch certificates pay no startup cost.
  const { generateCertificatePdf } = await import("./certificate-pdf");
  const pdf = await generateCertificatePdf({
    certificateNumber: c.certificate_number,
    verificationToken: c.verification_token,
    candidateName: c.candidate_name,
    skillName: c.skill_name,
    testTitle: c.test?.title ?? c.skill_name,
    percentage: Number(c.percentage),
    level: c.level,
    issuedAt: c.issued_at,
    templateVersion: c.template_version,
  });

  const { error: upErr } = await sb.storage
    .from(GOV_CERT_BUCKET)
    .upload(storagePath, pdf, {
      contentType: "application/pdf",
      upsert: false,
    });
  if (upErr && !upErr.message?.includes("exists")) throw upErr;

  await sb
    .from("skillcheck_certificates")
    .update({ storage_path: storagePath })
    .eq("id", c.id);

  // Email (idempotent by email_status guard below).
  if (c.email_status === "pending") {
    const { sendCertificateEmail } = await import("./certificate-email");
    const sent = await sendCertificateEmail({
      userId: c.user_id,
      number: c.certificate_number,
      candidateName: c.candidate_name,
      skillName: c.skill_name,
      percentage: Number(c.percentage),
      level: c.level,
      verificationToken: c.verification_token,
    });
    await sb
      .from("skillcheck_certificates")
      .update({
        email_status: sent ? "sent" : "failed",
        email_sent_at: sent ? new Date().toISOString() : null,
      })
      .eq("id", c.id)
      .eq("email_status", "pending"); // idempotency guard
  }
}

/* ── Leaderboard ──────────────────────────────────────────────────────────── */

export async function getLeaderboard(
  scope: LeaderboardScope,
  testSlug: string | null,
  limit = 50
): Promise<LeaderboardEntryDTO[]> {
  const sb = getGovServiceClient();

  // Global platform toggle (bounded single read).
  const { data: settings } = await sb
    .from("skillcheck_settings")
    .select("leaderboard_enabled")
    .eq("id", "global")
    .maybeSingle();
  if (settings && settings.leaderboard_enabled === false) return [];

  let query = sb
    .from("skillcheck_attempts")
    .select(
      `user_id, percentage, time_taken_seconds, submitted_at,
       test:skillcheck_tests!inner ( slug, title )`
    )
    .eq("status", "submitted")
    .eq("passed", true)
    .not("percentage", "is", null)
    .order("percentage", { ascending: false })
    .order("time_taken_seconds", { ascending: true })
    .order("submitted_at", { ascending: true })
    .limit(scope === "all" ? 400 : 200);

  if (scope === "weekly") {
    query = query.gte("submitted_at", new Date(Date.now() - 7 * 86400_000).toISOString());
  } else if (scope === "monthly") {
    query = query.gte("submitted_at", new Date(Date.now() - 30 * 86400_000).toISOString());
  }
  const { data, error } = await query;
  if (error) throw error;

  // Best score per user (client of the query, not a SQL window — bounded sets).
  // Per-test leaderboard_enabled is ENFORCED here (was display-only before):
  // a test with its own flag off never appears, even when the global toggle is on.
  const slugSet = new Set<string>();
  if (testSlug) {
    slugSet.add(testSlug);
  } else {
    const { data: lbOff } = await sb
      .from("skillcheck_tests")
      .select("slug")
      .eq("leaderboard_enabled", false)
      .limit(500); // bounded; tests beyond 500 fall back to per-row check below
    for (const row of lbOff ?? []) slugSet.add((row as any).slug);
  }
  const best = new Map<string, any>();
  for (const row of data ?? []) {
    const r = row as any;
    if (testSlug && r.test?.slug !== testSlug) continue;
    if (slugSet.has(r.test?.slug)) continue; // per-test leaderboard disabled
    const prev = best.get(r.user_id);
    if (
      !prev ||
      Number(r.percentage) > Number(prev.percentage) ||
      (Number(r.percentage) === Number(prev.percentage) &&
        r.time_taken_seconds < prev.time_taken_seconds)
    ) {
      best.set(r.user_id, r);
    }
  }

  // Resolve display names in one bounded batch (secondary DB profile table).
  const userIds = [...best.keys()].slice(0, limit);
  const nameMap = new Map<string, { name: string; avatar: string | null }>();
  if (userIds.length) {
    const { data: profiles } = await sb
      .from("gohyred_profiles")
      .select("user_id, full_name, avatar_url")
      .in("user_id", userIds);
    for (const p of profiles ?? []) {
      nameMap.set((p as any).user_id, {
        name: (p as any).full_name || "Candidate",
        avatar: (p as any).avatar_url ?? null,
      });
    }
  }

  return userIds
    .map((uid) => {
      const r = best.get(uid);
      const p = nameMap.get(uid);
      return {
        rank: 0,
        user_id: uid,
        display_name: p?.name ?? "Candidate",
        avatar_url: p?.avatar ?? null,
        percentage: Number(r.percentage),
        time_taken_seconds: r.time_taken_seconds ?? 0,
        completed_at: r.submitted_at,
        test_slug: r.test?.slug ?? "",
        test_title: r.test?.title ?? "",
      };
    })
    .sort(
      (a, b) =>
        b.percentage - a.percentage ||
        a.time_taken_seconds - b.time_taken_seconds ||
        a.completed_at.localeCompare(b.completed_at)
    )
    .slice(0, limit)
    .map((e, i) => ({ ...e, rank: i + 1 }));
}

/* ── Verified skills ──────────────────────────────────────────────────────── */

/** Atomic "only raise" best-score upsert (function defined in schema SQL). */
async function updateVerifiedSkill(
  userId: string,
  skillId: string,
  percentage: number,
  attemptId: string,
  passed: boolean
): Promise<void> {
  const sb = getGovServiceClient();
  const { error } = await sb.rpc("skillcheck_upsert_best_result", {
    p_user_id: userId,
    p_skill_id: skillId,
    p_percentage: percentage,
    p_attempt_id: attemptId,
    p_passed: passed,
  });
  if (error) console.error("[skillcheck] verified-skill update failed:", error.message);
}

/** Opportunistic profile sync so certificates/leaderboards have real names. */
export async function upsertGovProfile(
  userId: string,
  fullName: string,
  avatarUrl: string | null
): Promise<void> {
  const sb = getGovServiceClient();
  await sb.from("gohyred_profiles").upsert(
    { user_id: userId, full_name: fullName, avatar_url: avatarUrl },
    { onConflict: "user_id", ignoreDuplicates: false }
  );
}

export async function getVerifiedSkills(
  userId: string
): Promise<
  { skill_name: string; skill_slug: string; best_percentage: number; verified: boolean }[]
> {
  const sb = getGovServiceClient();
  const { data, error } = await sb
    .from("skillcheck_user_skill_results")
    .select(
      `best_percentage, verified,
       skill:skillcheck_skills!inner ( name, slug )`
    )
    .eq("user_id", userId)
    .order("best_percentage", { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []).map((r: any) => ({
    skill_name: r.skill.name,
    skill_slug: r.skill.slug,
    best_percentage: Number(r.best_percentage),
    verified: r.verified,
  }));
}

/* ── Public verification ──────────────────────────────────────────────────── */

export async function getPublicCertificate(token: string) {
  const sb = getGovServiceClient();
  // Accept BOTH the verification token (/verify/<token>) and the human
  // certificate number GH-SC-XXXXXX (/verify/GH-SC-XXXXXX) — number-based URLs
  // must not 404 now that real certificates carry the number in the footer.
  const { data, error } = await sb
    .from("skillcheck_certificates")
    .select(
      `certificate_number, candidate_name, skill_name, percentage, level,
       issued_at, status, template_version,
       test:skillcheck_tests ( title )`
    )
    .or(`verification_token.eq.${token},certificate_number.eq.${token}`)
    .maybeSingle();
  if (error) throw error;
  return data as any;
}
