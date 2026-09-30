import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { verifyAdmin } from "@/lib/admin-auth";

export const metadata: Metadata = {
  title: "SkillCheck Admin | Gohyred",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

const tabs = [
  { href: "/admin-console/skillcheck", label: "Overview", exact: true },
  { href: "/admin-console/skillcheck/skills", label: "Skills" },
  { href: "/admin-console/skillcheck/tests", label: "Tests" },
  { href: "/admin-console/skillcheck/questions", label: "Question Bank" },
  { href: "/admin-console/skillcheck/attempts", label: "Attempts" },
  { href: "/admin-console/skillcheck/certificates", label: "Certificates" },
  { href: "/admin-console/skillcheck/settings", label: "Settings" },
];

export default async function SkillCheckAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await verifyAdmin();
  if (!admin) redirect("/admin-console");

  return (
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">SkillCheck</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage skills, tests, the question bank, attempts, and certificates.
        </p>
      </header>
      <nav aria-label="SkillCheck admin sections" className="mt-5 flex flex-wrap gap-1.5 border-b pb-3">
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className="rounded-lg px-3.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <div className="mt-6">{children}</div>
    </div>
  );
}
