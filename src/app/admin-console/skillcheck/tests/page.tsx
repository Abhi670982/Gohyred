import { AdminTestsClient } from "@/components/skillcheck/admin-tests-client";
import { getGovServiceClient } from "@/lib/gov-supabase";

export const dynamic = "force-dynamic";

export default async function AdminTestsPage() {
  const sb = getGovServiceClient();
  const [{ data: tests }, { data: skills }] = await Promise.all([
    sb
      .from("skillcheck_tests")
      .select(
        `id, slug, title, difficulty, duration_seconds, question_count, passing_score,
         max_attempts, retake_cooldown_hours, status,
         skill:skillcheck_skills ( id, name )`
      )
      .order("created_at", { ascending: false })
      .limit(200),
    sb
      .from("skillcheck_skills")
      .select("id, name, status")
      .order("sort_order")
      .limit(200),
  ]);
  return (
    <AdminTestsClient
      initialTests={(tests ?? []) as any}
      skills={(skills ?? []) as any}
    />
  );
}
