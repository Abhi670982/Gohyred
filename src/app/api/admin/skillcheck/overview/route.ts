import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { getGovServiceClient } from "@/lib/gov-supabase";
import { getCache, setCache } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

/**
 * GET — real aggregates only. Values are null when no data exists so the UI
 * shows honest empty states instead of zeros/fake numbers.
 * Cached 60s via the existing server cache (no new cache system).
 */
export async function GET() {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });

  const cached = await getCache<any>("skillcheck:admin:overview");
  if (cached) return NextResponse.json(cached);

  const sb = getGovServiceClient();
  const count = async (table: string, eq?: [string, string]) => {
    let q = sb.from(table).select("id", { count: "exact", head: true });
    if (eq) q = q.eq(eq[0], eq[1]);
    const { count } = await q;
    return count ?? 0;
  };

  const [published, draft, questions, attempts, passed, certificates] =
    await Promise.all([
      count("skillcheck_tests", ["status", "published"]),
      count("skillcheck_tests", ["status", "draft"]),
      count("skillcheck_questions", ["status", "active"]),
      count("skillcheck_attempts", ["status", "submitted"]),
      sb.from("skillcheck_attempts").select("id", { count: "exact", head: true }).eq("passed", true).then((r) => r.count ?? 0),
      count("skillcheck_certificates", ["status", "active"]),
    ]);

  // Popular skills by submitted attempts (bounded; null-safe).
  const { data: skillRows } = await sb
    .from("skillcheck_attempts")
    .select(
      `test_id,
       test:skillcheck_tests ( skill:skillcheck_skills ( name ) )`
    )
    .eq("status", "submitted")
    .limit(500);
  const skillCounts = new Map<string, number>();
  for (const r of skillRows ?? []) {
    const name = (r as any)?.test?.skill?.name;
    if (!name) continue;
    skillCounts.set(name, (skillCounts.get(name) ?? 0) + 1);
  }
  const popularSkills = [...skillCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, attempts]) => ({ name, attempts }));

  const payload = {
    published_tests: published || null,
    draft_tests: draft || null,
    active_questions: questions || null,
    total_attempts: attempts || null,
    passed_attempts: passed || null,
    certificates_issued: certificates || null,
    popular_skills: popularSkills.length ? popularSkills : null,
  };
  await setCache("skillcheck:admin:overview", payload, 60);
  return NextResponse.json(payload);
}
