import { AdminCertificatesClient } from "@/components/skillcheck/admin-certificates-client";
import { getGovServiceClient, GOV_CERT_BUCKET } from "@/lib/gov-supabase";

export const dynamic = "force-dynamic";

export default async function AdminCertificatesPage() {
  const sb = getGovServiceClient();
  const [{ data: certs }, { data: templates }] = await Promise.all([
    sb
      .from("skillcheck_certificates")
      .select(
        `id, certificate_number, candidate_name, skill_name, percentage, level,
         issued_at, status, email_status, template_version`
      )
      .order("issued_at", { ascending: false })
      .range(0, 24),
    sb
      .from("skillcheck_certificate_templates")
      .select("*")
      .order("uploaded_at", { ascending: false })
      .limit(50),
  ]);

  // Signed preview URLs for template versions.
  const templatesWithPreview = await Promise.all(
    (templates ?? []).map(async (t: any) => {
      const folder = `certificates/templates/${t.version}`;
      const { data: files } = await sb.storage.from(GOV_CERT_BUCKET).list(folder, { limit: 5 });
      const file =
        (files ?? []).find((f) => f.name.startsWith("master.")) ??
        (files ?? []).find((f) => f.name.startsWith("template."));
      let preview_url: string | null = null;
      if (file) {
        const { data: signed } = await sb.storage
          .from(GOV_CERT_BUCKET)
          .createSignedUrl(`${folder}/${file.name}`, 600);
        preview_url = signed?.signedUrl ?? null;
      }
      return { ...t, preview_url };
    })
  );

  return (
    <AdminCertificatesClient
      certificates={(certs ?? []) as any}
      templates={templatesWithPreview as any}
    />
  );
}
