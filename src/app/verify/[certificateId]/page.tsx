import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, ShieldX } from "lucide-react";
import { getPublicCertificate } from "@/lib/skillcheck/gov-queries";
import { GohyredLogo } from "@/components/ui/gohyred-logo";

interface Props {
  params: Promise<{ certificateId: string }>;
}

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Verify Certificate | Gohyred SkillCheck",
  robots: { index: false },
};

export default async function VerifyPage({ params }: Props) {
  const { certificateId } = await params;
  let cert: any = null;
  try {
    cert = await getPublicCertificate(certificateId);
  } catch (err) {
    console.error("[verify page]", err);
  }

  const valid = cert && cert.status === "active";

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-3xl items-center px-4">
          <Link href="/" aria-label="Gohyred home">
            <GohyredLogo />
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-start justify-center px-4 py-10 sm:py-16">
        <div className="w-full max-w-md">
          {valid ? (
            <div className="rounded-2xl border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <BadgeCheck className="h-6 w-6" />
                </span>
                <div>
                  <h1 className="text-lg font-semibold tracking-tight">Verified Certificate</h1>
                  <p className="text-xs text-muted-foreground">
                    This certificate was issued by Gohyred SkillCheck.
                  </p>
                </div>
              </div>
              <dl className="mt-6 divide-y text-sm">
                {[
                  ["Candidate", cert.candidate_name],
                  ["Skill", cert.skill_name],
                  ["Assessment", cert.test?.title ?? cert.skill_name],
                  ["Score", `${Math.round(Number(cert.percentage))}%`],
                  ["Level", cert.level],
                  [
                    "Issued",
                    new Date(cert.issued_at).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    }),
                  ],
                  ["Certificate ID", cert.certificate_number],
                ].map(([label, value]) => (
                  <div key={label as string} className="flex items-start justify-between gap-4 py-2.5">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="text-right font-medium">{value as string}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
                Gohyred SkillCheck certificates reflect performance on Gohyred&apos;s own
                assessments. Anyone can verify this certificate using its ID or QR code at
                this page.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border bg-card p-8 text-center">
              <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                <ShieldX className="h-6 w-6" />
              </span>
              <h1 className="mt-4 text-lg font-semibold tracking-tight">
                Certificate not found
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                No valid certificate exists for this link. Check the ID or contact the
                certificate holder.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
