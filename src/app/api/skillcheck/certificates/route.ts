import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getGovServiceClient, GOV_CERT_BUCKET } from "@/lib/gov-supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId } = await auth();
    if (!userId)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const sb = getGovServiceClient();
    const { data, error } = await sb
      .from("skillcheck_certificates")
      .select(
        `id, certificate_number, percentage, level, issued_at, status, storage_path,
         verification_token,
         skill:skillcheck_skills ( name, slug )`
      )
      .eq("user_id", userId)
      .order("issued_at", { ascending: false })
      .limit(100);
    if (error) throw error;

    const certs = await Promise.all(
      (data ?? []).map(async (c: any) => {
        let download_url: string | null = null;
        if (c.storage_path) {
          const { data: signed } = await sb.storage
            .from(GOV_CERT_BUCKET)
            .createSignedUrl(c.storage_path, 60 * 10);
          download_url = signed?.signedUrl ?? null;
        }
        return { ...c, download_url };
      })
    );
    return NextResponse.json({ certificates: certs });
  } catch (err: any) {
    console.error("[api/skillcheck/certificates]", err?.message ?? err);
    return NextResponse.json(
      { error: "Could not load certificates" },
      { status: 500 }
    );
  }
}
