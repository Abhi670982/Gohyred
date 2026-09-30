import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { getGovServiceClient, GOV_CERT_BUCKET } from "@/lib/gov-supabase";
import { CertificateViewClient } from "@/components/skillcheck/certificate-view-client";

export const metadata: Metadata = {
  title: "Certificate | Gohyred SkillCheck",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

export default async function CertificateViewPage({
  params,
}: {
  params: Promise<{ certificateId: string }>;
}) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in?redirect_url=/skillcheck/certificates");
  const { certificateId } = await params;

  const sb = getGovServiceClient();
  const { data: cert } = await sb
    .from("skillcheck_certificates")
    .select(
      `id, certificate_number, verification_token, percentage, level, issued_at,
       status, template_version, storage_path, candidate_name,
       skill:skillcheck_skills ( name ),
       attempt:skillcheck_attempts ( test:skillcheck_tests ( title ) )`
    )
    .eq("id", certificateId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!cert) notFound();

  // Preview image (active template) for on-screen display.
  const { data: tpl } = await sb
    .from("skillcheck_certificate_templates")
    .select("version, storage_path")
    .eq("version", (cert as any).template_version)
    .maybeSingle();
  let previewUrl: string | null = null;
  if (tpl) {
    const folder = `certificates/templates/${(tpl as any).version}`;
    const { data: files } = await sb.storage.from(GOV_CERT_BUCKET).list(folder, { limit: 5 });
    const file =
      (files ?? []).find((f) => f.name.startsWith("master.")) ??
      (files ?? []).find((f) => f.name.startsWith("template."));
    if (file) {
      const { data: signed } = await sb.storage
        .from(GOV_CERT_BUCKET)
        .createSignedUrl(`${folder}/${file.name}`, 600);
      previewUrl = signed?.signedUrl ?? null;
    }
  }

  const c = cert as any;
  return (
    <CertificateViewClient
      certificate={{ ...c, test_title: c.attempt?.test?.title ?? null }}
      previewUrl={previewUrl}
    />
  );
}
