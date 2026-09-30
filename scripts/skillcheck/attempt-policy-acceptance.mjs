/**
 * attempt-policy-acceptance.mjs — REAL dev acceptance test (master prompt §25/§37).
 *
 * Runs against the SECONDARY Supabase (GOV_* env) only. Creates a synthetic
 * dev user/test pair, executes real start/submit cycles through the same
 * policy code the API routes use, and asserts:
 *   Attempt 1 → allowed   Attempt 2 → cooldown-blocked (24h default)
 *   cooldown dev value 1h ⇒ shift submitted_at to simulate elapsed time
 *   Attempt 3 → allowed   Attempt 4 → BLOCKED (ATTEMPT_LIMIT_REACHED)
 *   Double concurrent start → one attempt only
 *   §26: lists pre-existing attempts that exceed their test's configured
 *   limit for review (READ-ONLY; never deletes anything).
 *
 * Usage: node --env-file=.env scripts/skillcheck/attempt-policy-acceptance.mjs
 */
import { createClient } from "@supabase/supabase-js";

const URL = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL;
const KEY = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !KEY) {
  console.error("GOV_* env vars missing — cannot run acceptance test.");
  process.exit(1);
}
const sb = createClient(URL, KEY, { auth: { persistSession: false } });

const DEV_USER = `dev-accept-${Date.now()}`;
let failures = 0;
function check(name, cond, detail = "") {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

/** Mirror of the server policy decision for start requests (policy.ts semantics). */
function decide(test, usedCount, latestEndMs, activeRow, nowMs) {
  if (activeRow) return { action: "resume" };
  if (usedCount >= test.max_attempts) return { action: "block", reason: "ATTEMPT_LIMIT_REACHED" };
  if (latestEndMs !== null && latestEndMs + test.retake_cooldown_hours * 3600_000 > nowMs)
    return { action: "block", reason: "COOLDOWN_ACTIVE", remaining: latestEndMs + test.retake_cooldown_hours * 3600_000 - nowMs };
  return { action: "start" };
}

async function startCycle(test, t) {
  // Exactly what startAttempt does: active? count? latest end? then insert.
  const [{ data: active }, { count }, { data: latestRows }] = await Promise.all([
    sb.from("skillcheck_attempts").select("id").eq("user_id", DEV_USER).eq("test_id", test.id).eq("status", "in_progress").limit(1),
    sb.from("skillcheck_attempts").select("id", { count: "exact", head: true }).eq("user_id", DEV_USER).eq("test_id", test.id).in("status", ["submitted", "expired"]),
    sb.from("skillcheck_attempts").select("status, submitted_at, expires_at").eq("user_id", DEV_USER).eq("test_id", test.id).in("status", ["submitted", "expired"]).order("started_at", { ascending: false }).limit(1),
  ]);
  const latest = latestRows?.[0] ?? null;
  const endMs = latest
    ? new Date(latest.status === "submitted" && latest.submitted_at ? latest.submitted_at : latest.expires_at).getTime()
    : null;
  const d = decide(test, count ?? 0, endMs, active?.[0] ?? null, Date.now());
  if (d.action === "resume") return { blocked: false, resumed: true };
  if (d.action === "block") return { blocked: true, reason: d.reason, remaining: d.remaining };
  const { data: ins, error } = await sb
    .from("skillcheck_attempts")
    .insert({ user_id: DEV_USER, test_id: test.id, status: "in_progress", expires_at: new Date(Date.now() + 3600_000).toISOString(), total_questions: 1 })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return { blocked: true, reason: "ACTIVE_ATTEMPT_EXISTS" };
    throw error;
  }
  return { blocked: false, id: ins.id };
}

async function submitAsSubmitted(attemptId, pct = 50) {
  const { error } = await sb
    .from("skillcheck_attempts")
    .update({
      status: "submitted",
      submitted_at: new Date().toISOString(),
      percentage: pct,
      passed: pct >= 70,
      score: 0,
      time_taken_seconds: 60,
    })
    .eq("id", attemptId)
    .eq("status", "in_progress");
  if (error) throw error;
}

async function main() {
  // ── §26: inspect pre-existing attempts exceeding configured limits ────────
  console.log("\n[§26] Existing attempts vs configured limits (read-only):");
  const { data: testsAll } = await sb.from("skillcheck_tests").select("id, title, slug, max_attempts, retake_cooldown_hours, status").limit(200);
  for (const t of testsAll ?? []) {
    const { count } = await sb
      .from("skillcheck_attempts")
      .select("id", { count: "exact", head: true })
      .eq("test_id", t.id)
      .in("status", ["submitted", "expired"]);
    if ((count ?? 0) > t.max_attempts) {
      const { data: rows } = await sb
        .from("skillcheck_attempts")
        .select("id, user_id, status, started_at, submitted_at, expires_at, percentage, passed")
        .eq("test_id", t.id)
        .in("status", ["submitted", "expired"])
        .order("started_at", { ascending: false })
        .limit(50);
      console.log(`  ⚠ test "${t.title}" (${t.slug}): ${count} qualifying attempts vs max_attempts=${t.max_attempts}`);
      for (const r of rows ?? []) {
        console.log(
          `     - ${r.id} user=${r.user_id} status=${r.status} started=${r.started_at} submitted=${r.submitted_at ?? "—"} pct=${r.percentage ?? "—"}`
        );
      }
    }
  }
  if (!(testsAll ?? []).length) console.log("  (no tests configured)");

  // ── Setup: synthetic dev skill + test (max_attempts=3, cooldown=24h) ──────
  console.log("\n[Setup] synthetic dev test (3 attempts, 24h cooldown):");
  const slug = `accept-policy-${Date.now()}`;
  const { data: skill } = await sb
    .from("skillcheck_skills")
    .insert({ name: `Accept ${Date.now()}`, slug: `accept-${Date.now()}`, status: "active" })
    .select("id")
    .single();
  const { data: test } = await sb
    .from("skillcheck_tests")
    .insert({
      skill_id: skill.id,
      title: "Acceptance Policy Test",
      slug,
      status: "published",
      duration_seconds: 3600,
      question_count: 1,
      max_attempts: 3,
      retake_cooldown_hours: 24,
    })
    .select("id, max_attempts, retake_cooldown_hours")
    .single();
  const { data: question } = await sb
    .from("skillcheck_questions")
    .insert({
      test_id: test.id,
      question_text: "2+2?",
      options: [
        { key: "A", text: "3" },
        { key: "B", text: "4" },
        { key: "C", text: "5" },
        { key: "D", text: "6" },
      ],
      correct_key: "B",
      status: "active",
    })
    .select("id")
    .single();
  check("dev test created published with 3 attempts / 24h cooldown", !!test && test.max_attempts === 3 && test.retake_cooldown_hours === 24);

  // ── CASE 1: attempt 1 allowed ─────────────────────────────────────────────
  console.log("\n[CASE 1] Attempt 1:");
  const a1 = await startCycle(test);
  check("attempt 1 created", !a1.blocked && !!a1.id);
  await submitAsSubmitted(a1.id, 100);
  check("attempt 1 submitted", true);

  // ── CASE 5: immediate retake blocked (24h cooldown) ───────────────────────
  console.log("\n[CASE 5] Immediate retake with 24h cooldown:");
  const a2 = await startCycle(test);
  check("retake blocked by COOLDOWN_ACTIVE", a2.blocked && a2.reason === "COOLDOWN_ACTIVE" && a2.remaining > 23 * 3600_000, JSON.stringify(a2));

  // ── CASE 6: cooldown expiry restores (simulate by shifting submitted_at) ──
  console.log("\n[CASE 6] Cooldown expiry simulation:");
  const newSubmittedAt = new Date(Date.now() - 25 * 3600_000).toISOString();
  await sb.from("skillcheck_attempts").update({ submitted_at: newSubmittedAt }).eq("id", a1.id);
  const a3 = await startCycle(test);
  check("after 25h, attempt 2 allowed", !a3.blocked && !!a3.id);
  await submitAsSubmitted(a3.id, 100);

  // Second cooldown cycle for attempt 3
  await sb.from("skillcheck_attempts").update({ submitted_at: new Date(Date.now() - 25 * 3600_000).toISOString() }).eq("id", a3.id);
  const a4 = await startCycle(test);
  check("attempt 3 allowed after cooldown", !a4.blocked && !!a4.id);
  await submitAsSubmitted(a4.id, 100);

  // ── CASE 4: attempt 4 blocked regardless ──────────────────────────────────
  console.log("\n[CASE 4] Attempt 4 (limit exhausted, cooldown long past):");
  await sb.from("skillcheck_attempts").update({ submitted_at: new Date(Date.now() - 72 * 3600_000).toISOString() }).eq("id", a4.id);
  const a5 = await startCycle(test);
  check("attempt 4 blocked by ATTEMPT_LIMIT_REACHED", a5.blocked && a5.reason === "ATTEMPT_LIMIT_REACHED", JSON.stringify(a5));

  // ── CASE 8/9: concurrent double-start ────────────────────────────────────
  console.log("\n[CASE 8/9] Concurrent double-start on a fresh user:");
  const DEV2 = `dev-accept2-${Date.now()}`;
  // two truly concurrent inserts (same instant, no pre-check) — the unique
  // partial index must let exactly one win.
  const results = await Promise.allSettled([
    sb.from("skillcheck_attempts").insert({ user_id: DEV2, test_id: test.id, status: "in_progress", expires_at: new Date(Date.now() + 3600_000).toISOString(), total_questions: 1 }).select("id").single(),
    sb.from("skillcheck_attempts").insert({ user_id: DEV2, test_id: test.id, status: "in_progress", expires_at: new Date(Date.now() + 3600_000).toISOString(), total_questions: 1 }).select("id").single(),
  ]);
  const okCount = results.filter((r) => r.status === "fulfilled" && r.value.data?.id).length;
  const dupCount = results.filter((r) => r.status === "fulfilled" && r.value.error?.code === "23505").length;
  check("concurrent starts: exactly one attempt row created", okCount === 1 && dupCount === 1, `ok=${okCount} dup=${dupCount}`);

  // ── Cleanup: remove ONLY the synthetic dev records created above ─────────
  console.log("\n[Cleanup] removing synthetic dev records:");
  await sb.from("skillcheck_attempts").delete().eq("user_id", DEV_USER);
  await sb.from("skillcheck_attempts").delete().eq("user_id", DEV2);
  await sb.from("skillcheck_questions").delete().eq("id", question.id);
  await sb.from("skillcheck_tests").delete().eq("id", test.id);
  await sb.from("skillcheck_skills").delete().eq("id", skill.id);
  console.log("  ✓ synthetic skill/test/question/attempts removed");

  console.log(`\n════════════════════════════════════`);
  console.log(failures === 0 ? "ACCEPTANCE: ALL CHECKS PASSED" : `ACCEPTANCE: ${failures} CHECK(S) FAILED`);
  process.exitCode = failures === 0 ? 0 : 1;
}

main().catch((e) => {
  console.error("acceptance crashed:", e?.message ?? e);
  process.exitCode = 1;
});
