import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { getGovServiceClient } from "@/lib/gov-supabase";

export const dynamic = "force-dynamic";

interface IncomingQuestion {
  question_text?: unknown;
  difficulty?: unknown;
  topic?: unknown;
  options?: unknown;
  correct_key?: unknown;
  explanation?: unknown;
}

function normalizeOptionList(options: unknown):
  | { key: string; text: string }[]
  | null {
  if (!Array.isArray(options) || options.length !== 4) return null;
  const out: { key: string; text: string }[] = [];
  for (let i = 0; i < 4; i++) {
    const o = options[i] as any;
    const text = typeof o === "string" ? o : o?.text;
    if (typeof text !== "string" || !text.trim()) return null;
    out.push({ key: ["A", "B", "C", "D"][i], text: text.trim() });
  }
  return out;
}

function validateQuestion(q: IncomingQuestion): string | null {
  if (typeof q.question_text !== "string" || !q.question_text.trim())
    return "Question text is required";
  const opts = normalizeOptionList(q.options);
  if (!opts) return "Exactly four non-empty options are required";
  if (typeof q.correct_key !== "string" || !/^[ABCD]$/.test(q.correct_key))
    return "correct_key must be one of A, B, C, D";
  return null;
}

function rowForInsert(testId: string, q: IncomingQuestion) {
  return {
    test_id: testId,
    question_text: String(q.question_text).trim(),
    question_type: "mcq_single",
    difficulty: ["Beginner", "Intermediate", "Advanced"].includes(q.difficulty as string)
      ? q.difficulty
      : "Intermediate",
    topic: typeof q.topic === "string" && q.topic.trim() ? q.topic.trim() : null,
    options: normalizeOptionList(q.options),
    correct_key: q.correct_key,
    explanation: typeof q.explanation === "string" ? q.explanation : null,
    status: "active",
  };
}

/** GET — paginated question list with filters. Admin-only (includes answers). */
export async function GET(req: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const { searchParams } = new URL(req.url);
  const testId = searchParams.get("test_id");
  const status = searchParams.get("status") ?? "active";
  const search = searchParams.get("q");
  const page = Math.max(1, Number(searchParams.get("page") ?? 1));
  const pageSize = 25;

  const sb = getGovServiceClient();
  let query = sb
    .from("skillcheck_questions")
    .select(
      `id, question_text, difficulty, topic, options, correct_key, explanation, status, test_id,
       test:skillcheck_tests ( title )`,
      { count: "exact" }
    )
    .order("created_at", { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (testId) query = query.eq("test_id", testId);
  if (status !== "all") query = query.eq("status", status);
  if (search) query = query.ilike("question_text", `%${search}%`);

  const { data, count, error } = await query;
  if (error)
    return NextResponse.json({ error: "Could not load questions" }, { status: 500 });
  return NextResponse.json({ questions: data, total: count ?? 0, page, pageSize });
}

/** POST — create one question, or bulk-import when body.questions is an array. */
export async function POST(req: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const b = await req.json().catch(() => null);
  const sb = getGovServiceClient();

  // Bulk import (JSON; validated before persistence).
  if (Array.isArray(b?.questions)) {
    if (!b.test_id)
      return NextResponse.json({ error: "test_id is required" }, { status: 400 });
    const rows: Record<string, unknown>[] = [];
    const errors: string[] = [];
    (b.questions as IncomingQuestion[]).forEach((q, i) => {
      const problem = validateQuestion(q);
      if (problem) {
        errors.push(`Question ${i + 1}: ${problem}`);
        return;
      }
      rows.push(rowForInsert(b.test_id, q));
    });
    if (errors.length)
      return NextResponse.json({ error: "Validation failed", details: errors }, { status: 400 });
    if (!rows.length)
      return NextResponse.json({ error: "No questions to import" }, { status: 400 });
    const { data, error } = await sb
      .from("skillcheck_questions")
      .insert(rows)
      .select("id");
    if (error)
      return NextResponse.json({ error: "Import failed" }, { status: 500 });
    return NextResponse.json({ imported: data.length }, { status: 201 });
  }

  // Single create.
  if (!b?.test_id)
    return NextResponse.json({ error: "test_id is required" }, { status: 400 });
  const problem = validateQuestion(b);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const { data, error } = await sb
    .from("skillcheck_questions")
    .insert(rowForInsert(b.test_id, b))
    .select("id")
    .single();
  if (error)
    return NextResponse.json({ error: "Could not create question" }, { status: 500 });
  return NextResponse.json({ id: data.id }, { status: 201 });
}

/** PATCH — edit or duplicate an existing question. */
export async function PATCH(req: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const b = await req.json().catch(() => null);
  const sb = getGovServiceClient();

  // Duplicate
  if (b?.duplicate && b?.id) {
    const { data: src } = await sb
      .from("skillcheck_questions")
      .select("test_id, question_text, difficulty, topic, options, correct_key, explanation")
      .eq("id", b.id)
      .maybeSingle();
    if (!src) return NextResponse.json({ error: "Question not found" }, { status: 404 });
    const s = src as any;
    const { data: copy, error } = await sb
      .from("skillcheck_questions")
      .insert({
        test_id: s.test_id,
        question_text: `(Copy) ${s.question_text}`,
        question_type: "mcq_single",
        difficulty: s.difficulty,
        topic: s.topic,
        options: s.options,
        correct_key: s.correct_key,
        explanation: s.explanation,
        status: "inactive",
      })
      .select("id")
      .single();
    if (error)
      return NextResponse.json({ error: "Could not duplicate question" }, { status: 500 });
    return NextResponse.json({ id: copy.id }, { status: 201 });
  }

  if (!b?.id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  const updates: Record<string, unknown> = {};
  if (typeof b.question_text === "string") updates.question_text = b.question_text.trim();
  if (typeof b.topic === "string") updates.topic = b.topic.trim() || null;
  if (typeof b.explanation === "string") updates.explanation = b.explanation;
  if (["Beginner", "Intermediate", "Advanced"].includes(b.difficulty))
    updates.difficulty = b.difficulty;
  if (b.options !== undefined) {
    const opts = normalizeOptionList(b.options);
    if (!opts) return NextResponse.json({ error: "Exactly four non-empty options are required" }, { status: 400 });
    updates.options = opts;
  }
  if (typeof b.correct_key === "string" && /^[ABCD]$/.test(b.correct_key))
    updates.correct_key = b.correct_key;
  if (["active", "inactive", "archived"].includes(b.status)) updates.status = b.status;

  const { error } = await sb
    .from("skillcheck_questions")
    .update(updates)
    .eq("id", b.id);
  if (error)
    return NextResponse.json({ error: "Could not update question" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
