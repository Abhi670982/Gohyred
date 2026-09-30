import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getGovServiceClient, GOV_CERT_BUCKET } from "@/lib/gov-supabase";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { userId } = await auth();
    if (!userId)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    const sb = getGovServiceClient();
    const { data: cert } = await sb
      .from("skillcheck_certificates")
      .select("storage_path, status")
      .eq("id", id)
      .eq("user_id", userId) // ownership enforced
      .maybeSingle();
    if (!cert || (cert as any).status !== "active" || !(cert as any).storage_path)
      return NextResponse.json({ error: "Certificate not found" }, { status: 404 });
    const { data: signed, error } = await sb.storage
      .from(GOV_CERT_BUCKET)
      .createSignedUrl((cert as any).storage_path, 60, {
        download: true,
      });
    if (error || !signed)
      return NextResponse.json(
        { error: "Your certificate PDF is still being generated. Try again shortly." },
        { status: 409 }
      );
    return NextResponse.redirect(signed.signedUrl);
  } catch (err: any) {
    console.error("[api/skillcheck/certificates/download]", err?.message ?? err);
    return NextResponse.json({ error: "Download failed" }, { status: 500 });
  }
}
