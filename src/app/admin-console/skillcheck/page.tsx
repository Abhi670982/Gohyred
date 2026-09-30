import Link from "next/link";
import {
  FileCheck2,
  HelpCircle,
  ListChecks,
  Target,
  Users,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

async function getOverview() {
  // Called server-side via internal function route handler to reuse caching.
  const { getGovServiceClient } = await import("@/lib/gov-supabase");
  const sb = getGovServiceClient();
  const count = async (table: string, eq?: [string, string]) => {
    let q = sb.from(table).select("id", { count: "exact", head: true });
    if (eq) q = q.eq(eq[0], eq[1]);
    const { count } = await q;
    return count ?? 0;
  };
  const [published, draft, questions, attempts, certificates] = await Promise.all([
    count("skillcheck_tests", ["status", "published"]),
    count("skillcheck_tests", ["status", "draft"]),
    count("skillcheck_questions", ["status", "active"]),
    count("skillcheck_attempts", ["status", "submitted"]),
    count("skillcheck_certificates", ["status", "active"]),
  ]);
  return { published, draft, questions, attempts, certificates };
}

export default async function SkillCheckAdminOverview() {
  let data: Awaited<ReturnType<typeof getOverview>> | null = null;
  try {
    data = await getOverview();
  } catch (err) {
    console.error("[skillcheck admin overview]", err);
  }

  const stats = data
    ? [
        { icon: ListChecks, label: "Published Tests", value: data.published },
        { icon: HelpCircle, label: "Draft Tests", value: data.draft },
        { icon: Target, label: "Active Questions", value: data.questions },
        { icon: Users, label: "Attempts", value: data.attempts },
        { icon: FileCheck2, label: "Certificates", value: data.certificates },
      ]
    : [];

  return (
    <div className="space-y-6">
      {data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {stats.map(({ icon: Icon, label, value }) => (
            <Card key={label} className="border">
              <CardContent className="p-4">
                <Icon className="h-4.5 w-4.5 text-primary" />
                <p className="mt-2 text-xl font-semibold tabular-nums">{value}</p>
                <p className="text-xs text-muted-foreground">{label}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="border">
          <CardContent className="p-6 text-sm text-muted-foreground">
            SkillCheck data is temporarily unavailable. The secondary database may not
            be provisioned yet — apply{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
              prisma/skillcheck/skillcheck-schema.sql
            </code>{" "}
            in the Supabase SQL editor.
          </CardContent>
        </Card>
      )}

      {data && data.published === 0 && (
        <Card className="border border-dashed">
          <CardContent className="p-8 text-center">
            <p className="text-sm font-medium">No tests configured yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Run <code className="rounded bg-muted px-1.5 py-0.5 text-xs">npm run skillcheck:seed</code>{" "}
              to load the starter skills and question bank, or create tests manually.
            </p>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { href: "/admin-console/skillcheck/tests", label: "Manage Tests", desc: "Create, publish, configure timers, passing score, retakes" },
          { href: "/admin-console/skillcheck/questions", label: "Question Bank", desc: "Add, edit, import, archive questions" },
          { href: "/admin-console/skillcheck/attempts", label: "Attempts", desc: "Inspect candidate attempts and scores" },
          { href: "/admin-console/skillcheck/certificates", label: "Certificates", desc: "Issued certificates and the master template" },
        ].map(({ href, label, desc }) => (
          <Link
            key={href}
            href={href}
            className="rounded-xl border bg-card p-4 transition-colors hover:bg-accent/40"
          >
            <p className="text-sm font-semibold">{label}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
