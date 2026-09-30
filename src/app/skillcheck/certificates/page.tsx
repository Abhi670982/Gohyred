import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { getGovServiceClient } from "@/lib/gov-supabase";
import { CertificatesClient } from "@/components/skillcheck/certificates-client";

export const metadata: Metadata = {
  title: "My Certificates | Gohyred SkillCheck",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

export default async function CertificatesPage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in?redirect_url=/skillcheck/certificates");

  let certificates: any[] = [];
  let error = false;
  try {
    const sb = getGovServiceClient();
    const { data } = await sb
      .from("skillcheck_certificates")
      .select(
        `id, certificate_number, percentage, level, issued_at, status,
         skill:skillcheck_skills ( name, slug )`
      )
      .eq("user_id", userId)
      .order("issued_at", { ascending: false })
      .limit(100);
    certificates = data ?? [];
  } catch (err) {
    console.error("[skillcheck certificates]", err);
    error = true;
  }

  return <CertificatesClient certificates={certificates} error={error} />;
}
