import { getGovServiceClient } from "@/lib/gov-supabase";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function AdminAttemptsPage() {
  const sb = getGovServiceClient();
  const { data: attempts } = await sb
    .from("skillcheck_attempts")
    .select(
      `id, status, started_at, submitted_at, score, total_questions, percentage, passed, time_taken_seconds, user_id,
       test:skillcheck_tests ( title,
         skill:skillcheck_skills ( name ) )`
    )
    .order("started_at", { ascending: false })
    .range(0, 49);

  const userIds = [...new Set((attempts ?? []).map((a: any) => a.user_id))].slice(0, 50);
  const nameMap = new Map<string, string>();
  if (userIds.length) {
    const { data: profiles } = await sb
      .from("gohyred_profiles")
      .select("user_id, full_name")
      .in("user_id", userIds);
    for (const p of profiles ?? [])
      nameMap.set((p as any).user_id, (p as any).full_name || "Candidate");
  }

  const rows = (attempts ?? []) as any[];

  return (
    <div className="space-y-4">
      <h2 className="text-base font-semibold tracking-tight">Recent Attempts</h2>
      {rows.length === 0 ? (
        <Card className="border border-dashed">
          <CardContent className="p-10 text-center text-sm text-muted-foreground">
            No attempts have been recorded yet. Attempts appear here as candidates take
            SkillChecks.
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Candidate</th>
                <th className="px-4 py-3 font-medium">Test</th>
                <th className="px-4 py-3 font-medium">Started</th>
                <th className="px-4 py-3 font-medium">Score</th>
                <th className="px-4 py-3 font-medium">Time</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="border-b last:border-0">
                  <td className="px-4 py-3 font-medium">{nameMap.get(a.user_id) ?? "Candidate"}</td>
                  <td className="px-4 py-3">{a.test?.title ?? "—"}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {new Date(a.started_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {a.status === "submitted"
                      ? `${Math.round(Number(a.percentage ?? 0))}% (${a.score}/${a.total_questions})`
                      : "—"}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-xs">
                    {a.time_taken_seconds ? `${Math.round(a.time_taken_seconds / 60)}m` : "—"}
                  </td>
                  <td className="px-4 py-3">
                    {a.status === "submitted" ? (
                      a.passed ? (
                        <Badge variant="outline" className="border-transparent bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                          Passed
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="border-transparent bg-amber-500/10 text-amber-600 dark:text-amber-400">
                          Failed
                        </Badge>
                      )
                    ) : (
                      <Badge variant="secondary">{a.status.replace("_", " ")}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
