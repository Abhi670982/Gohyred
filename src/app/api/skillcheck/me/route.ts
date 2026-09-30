import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getGovServiceClient } from "@/lib/gov-supabase";
import { getVerifiedSkills, upsertGovProfile } from "@/lib/skillcheck/gov-queries";
import { currentUser } from "@clerk/nextjs/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId } = await auth();
    if (!userId) return NextResponse.json({ authenticated: false });

    // Opportunistic profile sync (real name only, once per session effectively).
    try {
      const clerkUser = await currentUser();
      const fullName =
        [clerkUser?.firstName, clerkUser?.lastName].filter(Boolean).join(" ") || null;
      if (fullName) {
        await upsertGovProfile(userId, fullName, clerkUser?.imageUrl ?? null);
      }
    } catch {
      /* non-fatal */
    }

    const sb = getGovServiceClient();

    const [verified, certCount, attemptRows] = await Promise.all([
      getVerifiedSkills(userId),
      sb
        .from("skillcheck_certificates")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("status", "active"),
      sb
        .from("skillcheck_attempts")
        .select("submitted_at")
        .eq("user_id", userId)
        .eq("status", "submitted")
        .order("submitted_at", { ascending: false })
        .limit(60),
    ]);

    // Current streak: consecutive-day submitted attempts (real data only).
    const days = new Set(
      (attemptRows.data ?? []).map((r: any) =>
        new Date(r.submitted_at).toISOString().slice(0, 10)
      )
    );
    let streak = 0;
    const cursor = new Date();
    for (;;) {
      const key = cursor.toISOString().slice(0, 10);
      if (days.has(key)) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 1);
      } else break;
    }

    const completed = new Set(
      (attemptRows.data ?? []).map((r: any) => r.submitted_at)
    ).size;

    return NextResponse.json({
      authenticated: true,
      verified_skills: verified,
      certificates: certCount.count ?? 0,
      completed: attemptRows.count ?? completed,
      streak,
    });
  } catch (err: any) {
    console.error("[api/skillcheck/me]", err?.message ?? err);
    return NextResponse.json(
      { error: "Could not load your SkillCheck summary" },
      { status: 500 }
    );
  }
}
