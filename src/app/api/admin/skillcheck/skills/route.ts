import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { getGovServiceClient } from "@/lib/gov-supabase";

export const dynamic = "force-dynamic";

/** GET /api/admin/skillcheck/skills — list all skills (admin view). */
export async function GET() {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const sb = getGovServiceClient();
  const { data, error } = await sb
    .from("skillcheck_skills")
    .select("*")
    .order("sort_order", { ascending: true })
    .limit(200);
  if (error)
    return NextResponse.json({ error: "Could not load skills" }, { status: 500 });
  return NextResponse.json({ skills: data });
}

/** POST — create a skill. */
export async function POST(req: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (!body?.name || typeof body.name !== "string")
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  const slug =
    typeof body.slug === "string" && body.slug
      ? body.slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "")
      : body.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  const sb = getGovServiceClient();
  const { data, error } = await sb
    .from("skillcheck_skills")
    .insert({
      name: body.name.trim(),
      slug,
      description: body.description ?? null,
      category: body.category ?? "Programming",
      icon: body.icon ?? null,
      status: body.status === "inactive" ? "inactive" : "active",
      sort_order: Number(body.sort_order ?? 100),
    })
    .select("id")
    .single();
  if (error)
    return NextResponse.json(
      { error: error.code === "23505" ? "A skill with this slug already exists" : "Could not create skill" },
      { status: error.code === "23505" ? 409 : 500 }
    );
  return NextResponse.json({ id: data.id }, { status: 201 });
}

/** PATCH — update an existing skill. */
export async function PATCH(req: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (!body?.id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  const updates: Record<string, unknown> = {};
  if (typeof body.name === "string") updates.name = body.name.trim();
  if (typeof body.description === "string") updates.description = body.description;
  if (typeof body.category === "string") updates.category = body.category;
  if (typeof body.icon === "string") updates.icon = body.icon;
  if (body.status === "active" || body.status === "inactive") updates.status = body.status;
  if (Number.isFinite(Number(body.sort_order))) updates.sort_order = Number(body.sort_order);
  const sb = getGovServiceClient();
  const { error } = await sb
    .from("skillcheck_skills")
    .update(updates)
    .eq("id", body.id);
  if (error)
    return NextResponse.json({ error: "Could not update skill" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
