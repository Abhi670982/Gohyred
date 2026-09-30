import { AdminSkillsClient } from "@/components/skillcheck/admin-skills-client";
import { getGovServiceClient } from "@/lib/gov-supabase";

export const dynamic = "force-dynamic";

export default async function AdminSkillsPage() {
  const sb = getGovServiceClient();
  const { data: skills } = await sb
    .from("skillcheck_skills")
    .select("id, name, slug, description, category, icon, status, sort_order")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    .limit(200);
  return <AdminSkillsClient initialSkills={(skills ?? []) as any} />;
}
