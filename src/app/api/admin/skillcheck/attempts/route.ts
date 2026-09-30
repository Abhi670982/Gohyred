import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { getGovServiceClient } from "@/lib/gov-supabase";

export const dynamic = "force-dynamic";

/** GET — bounded recent attempts (safe inspection; no answer keys). */
export async function GET(req: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const { searchParams } = new URL(req.url);
  const page = Math.max(1, Number(searchParams.get("page") ?? 1));
  const pageSize = 25;

  const sb = getGovServiceClient();
  const { data, count, error } = await sb
    .from("skillcheck_attempts")
    .select(
      `id, status, started_at, submitted_at, score, total_questions, percentage, passed, time_taken_seconds, user_id,
       test:skillcheck_tests ( title, slug,
         skill:skillcheck_skills ( name ) )`,
      { count: "exact" }
    )
    .order("started_at", { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (error)
    return NextResponse.json({ error: "Could not load attempts" }, { status: 500 });

  // Resolve candidate display names in one bounded batch.
  const userIds = [...new Set((data ?? []).map((a: any) => a.user_id))].slice(0, 25);
  const nameMap = new Map<string, string>();
  if (userIds.length) {
    const { data: profiles } = await sb
      .from("gohyred_profiles")
      .select("user_id, full_name")
      .in("user_id", userIds);
    for (const p of profiles ?? [])
      nameMap.set((p as any).user_id, (p as any).full_name || "Candidate");
  }

  return NextResponse.json({
    attempts: (data ?? []).map((a: any) => ({
      ...a,
      candidate: nameMap.get(a.user_id) ?? "Candidate",
    })),
    total: count ?? 0,
    page,
    pageSize,
  });
}
