import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { getGovServiceClient } from "@/lib/gov-supabase";

export const dynamic = "force-dynamic";

/** GET — global SkillCheck settings (single row, defaults if missing). */
export async function GET() {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const sb = getGovServiceClient();
  const { data } = await sb
    .from("skillcheck_settings")
    .select("leaderboard_enabled, certificates_enabled, updated_at")
    .eq("id", "global")
    .maybeSingle();
  return NextResponse.json({
    leaderboard_enabled: data?.leaderboard_enabled ?? true,
    certificates_enabled: data?.certificates_enabled ?? true,
    updated_at: data?.updated_at ?? null,
  });
}

/** PATCH — update global toggles (partial updates allowed). */
export async function PATCH(req: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const b = await req.json().catch(() => null);
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof b?.leaderboard_enabled === "boolean")
    updates.leaderboard_enabled = b.leaderboard_enabled;
  if (typeof b?.certificates_enabled === "boolean")
    updates.certificates_enabled = b.certificates_enabled;
  const sb = getGovServiceClient();
  const { error } = await sb
    .from("skillcheck_settings")
    .update(updates)
    .eq("id", "global");
  if (error)
    return NextResponse.json({ error: "Could not update settings" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
