import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { getGovServiceClient, GOV_CERT_BUCKET } from "@/lib/gov-supabase";
import { getImageDimensions } from "@/lib/skillcheck/image-dimensions";

export const dynamic = "force-dynamic";

/** GET — issued certificates + current template state. */
export async function GET(req: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const { searchParams } = new URL(req.url);
  const view = searchParams.get("view") ?? "issued";

  const sb = getGovServiceClient();

  if (view === "templates") {
    const { data, error } = await sb
      .from("skillcheck_certificate_templates")
      .select("*")
      .order("uploaded_at", { ascending: false })
      .limit(50);
    if (error)
      return NextResponse.json({ error: "Could not load templates" }, { status: 500 });
    const templates = await Promise.all(
      (data ?? []).map(async (t: any) => {
        const folder = `certificates/templates/${t.version}`;
        const { data: files } = await sb.storage
          .from(GOV_CERT_BUCKET)
          .list(folder, { limit: 5 });
        let preview_url: string | null = null;
        const file =
          (files ?? []).find((f) => f.name.startsWith("master.")) ??
          (files ?? []).find((f) => f.name.startsWith("template."));
        if (file) {
          const { data: signed } = await sb.storage
            .from(GOV_CERT_BUCKET)
            .createSignedUrl(`${folder}/${file.name}`, 600);
          preview_url = signed?.signedUrl ?? null;
        }
        return { ...t, preview_url };
      })
    );
    return NextResponse.json({ templates });
  }

  const { data, count, error } = await sb
    .from("skillcheck_certificates")
    .select(
      `id, certificate_number, candidate_name, skill_name, percentage, level,
       issued_at, status, email_status, template_version,
       skill:skillcheck_skills ( name )`,
      { count: "exact" }
    )
    .order("issued_at", { ascending: false })
    .range(0, 24);
  if (error)
    return NextResponse.json({ error: "Could not load certificates" }, { status: 500 });
  return NextResponse.json({ certificates: data, total: count ?? 0 });
}

/**
 * POST — upload/replace the universal template (multipart form: file, version).
 * Creates the next version and sets it active; historical versions preserved.
 */
export async function POST(req: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File))
    return NextResponse.json({ error: "Template file is required" }, { status: 400 });
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type))
    return NextResponse.json(
      { error: "Template must be a PNG, JPG, or WebP image" },
      { status: 400 }
    );
  if (file.size > 5 * 1024 * 1024)
    return NextResponse.json({ error: "Template must be under 5 MB" }, { status: 400 });

  // Validate readability + landscape A4 aspect ratio (warn, never silently distort).
  const buf = Buffer.from(await file.arrayBuffer());
  const dims = getImageDimensions(buf, file.type);
  let warning: string | null = null;
  if (dims) {
    if (dims.width < 800 || dims.height < 500)
      return NextResponse.json(
        { error: "Template image is too small — use at least 800×500 px for a crisp A4 landscape certificate" },
        { status: 400 }
      );
    const ratio = dims.width / dims.height;
    const expected = 297 / 210; // ≈ 1.414
    if (Math.abs(ratio - expected) > 0.06) {
      warning = `Template aspect ratio (${ratio.toFixed(2)}) differs from A4 landscape (1.41). It will be fitted, not stretched — verify the preview after activating.`;
    }
  }

  const sb = getGovServiceClient();

  // Next version = max numeric suffix + 1.
  const { data: existing } = await sb
    .from("skillcheck_certificate_templates")
    .select("version")
    .order("uploaded_at", { ascending: false })
    .limit(50);
  const maxV = (existing ?? []).reduce((m, r: any) => {
    const n = parseInt(String(r.version).replace("v", ""), 10);
    return Number.isFinite(n) ? Math.max(m, n) : m;
  }, 0);
  const version = `v${maxV + 1}`;
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `certificates/templates/${version}/master.${ext}`;

  const { error: upErr } = await sb.storage
    .from(GOV_CERT_BUCKET)
    .upload(path, Buffer.from(await file.arrayBuffer()), {
      contentType: file.type,
      upsert: false,
    });
  if (upErr)
    return NextResponse.json({ error: "Upload failed" }, { status: 500 });

  // Deactivate others, insert new active version.
  await sb
    .from("skillcheck_certificate_templates")
    .update({ is_active: false })
    .eq("is_active", true);
  const { data: tpl, error } = await sb
    .from("skillcheck_certificate_templates")
    .insert({
      version,
      storage_path: path,
      file_name: file.name,
      file_size_bytes: file.size,
      is_active: true,
    })
    .select("id, version")
    .single();
  if (error)
    return NextResponse.json({ error: "Could not register template" }, { status: 500 });
  return NextResponse.json(
    { id: tpl.id, version: tpl.version, warning },
    { status: 201 }
  );
}

/** PATCH — set a historical version active (rollback). */
export async function PATCH(req: NextRequest) {
  const admin = await verifyAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const b = await req.json().catch(() => null);
  if (!b?.version)
    return NextResponse.json({ error: "version is required" }, { status: 400 });
  const sb = getGovServiceClient();
  await sb
    .from("skillcheck_certificate_templates")
    .update({ is_active: false })
    .eq("is_active", true);
  const { error } = await sb
    .from("skillcheck_certificate_templates")
    .update({ is_active: true })
    .eq("version", b.version);
  if (error)
    return NextResponse.json({ error: "Could not activate template" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
