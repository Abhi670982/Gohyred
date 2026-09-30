import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { getGovServiceClient } from "@/lib/gov-supabase";

export const dynamic = "force-dynamic";

const TEST_STATUSES = ["draft", "published", "archived"] as const;

/** GET — full admin test list with skill names and question counts. */
export async function GET() {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const sb = getGovServiceClient();
  const { data, error } = await sb
    .from("skillcheck_tests")
    .select(
      `id, slug, title, difficulty, duration_seconds, question_count, passing_score,
       max_attempts, retake_cooldown_hours, status, skill_id,
       skill:skillcheck_skills ( name )`
    )
    .order("created_at", { ascending: false })
    .limit(200);
  if (error)
    return NextResponse.json({ error: "Could not load tests" }, { status: 500 });
  return NextResponse.json({ tests: data });
}

/** POST — create a test. */
export async function POST(req: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const b = await req.json().catch(() => null);
  if (!b?.skill_id || !b?.title)
    return NextResponse.json({ error: "skill_id and title are required" }, { status: 400 });
  const slug =
    typeof b.slug === "string" && b.slug
      ? b.slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "")
      : b.title.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  const sb = getGovServiceClient();
  const { data, error } = await sb
    .from("skillcheck_tests")
    .insert({
      skill_id: b.skill_id,
      title: String(b.title).trim(),
      slug,
      description: b.description ?? null,
      difficulty: ["Beginner", "Intermediate", "Advanced"].includes(b.difficulty)
        ? b.difficulty
        : "Intermediate",
      duration_seconds: Math.max(60, Number(b.duration_seconds ?? 1200)),
      question_count: Math.max(1, Number(b.question_count ?? 20)),
      passing_score: Math.min(100, Math.max(1, Number(b.passing_score ?? 70))),
      max_attempts: Math.max(1, Number(b.max_attempts ?? 3)),
      retake_cooldown_hours: Math.max(0, Number(b.retake_cooldown_hours ?? 24)),
      auto_submit: b.auto_submit !== false,
      leaderboard_enabled: b.leaderboard_enabled !== false,
      certificate_enabled: b.certificate_enabled !== false,
      instructions: b.instructions ?? null,
      topics: Array.isArray(b.topics) ? b.topics : [],
      status: "draft",
    })
    .select("id")
    .single();
  if (error)
    return NextResponse.json(
      { error: error.code === "23505" ? "A test with this slug already exists" : "Could not create test" },
      { status: error.code === "23505" ? 409 : 500 }
    );
  return NextResponse.json({ id: data.id }, { status: 201 });
}

/** PATCH — update config or transition status. */
export async function PATCH(req: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const b = await req.json().catch(() => null);
  if (!b?.id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  const updates: Record<string, unknown> = {};
  const numeric = {
    duration_seconds: (v: number) => Math.max(60, v),
    question_count: (v: number) => Math.max(1, v),
    passing_score: (v: number) => Math.min(100, Math.max(1, v)),
    max_attempts: (v: number) => Math.max(1, v),
    retake_cooldown_hours: (v: number) => Math.max(0, v),
  } as const;
  for (const [key, clamp] of Object.entries(numeric)) {
    if (Number.isFinite(Number((b as any)[key]))) updates[key] = clamp(Number((b as any)[key]));
  }
  for (const key of ["title", "description", "instructions"] as const) {
    if (typeof (b as any)[key] === "string") updates[key] = (b as any)[key];
  }
  if (Array.isArray(b.topics)) updates.topics = b.topics;
  for (const key of ["auto_submit", "leaderboard_enabled", "certificate_enabled"] as const) {
    if (typeof (b as any)[key] === "boolean") updates[key] = (b as any)[key];
  }
  if (TEST_STATUSES.includes(b.status)) updates.status = b.status;
  const sb = getGovServiceClient();
  const { error } = await sb.from("skillcheck_tests").update(updates).eq("id", b.id);
  if (error)
    return NextResponse.json({ error: "Could not update test" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
