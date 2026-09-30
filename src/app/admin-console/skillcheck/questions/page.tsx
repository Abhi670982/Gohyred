import { AdminQuestionsClient } from "@/components/skillcheck/admin-questions-client";
import { getGovServiceClient } from "@/lib/gov-supabase";

export const dynamic = "force-dynamic";

export default async function AdminQuestionsPage() {
  const sb = getGovServiceClient();
  const { data: tests } = await sb
    .from("skillcheck_tests")
    .select("id, title, question_count, status")
    .order("created_at", { ascending: false })
    .limit(200);
  return <AdminQuestionsClient tests={(tests ?? []) as any} />;
}
