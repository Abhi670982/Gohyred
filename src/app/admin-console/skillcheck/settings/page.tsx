import { AdminSettingsClient } from "@/components/skillcheck/admin-settings-client";
import { getGovServiceClient } from "@/lib/gov-supabase";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  const sb = getGovServiceClient();
  const { data } = await sb
    .from("skillcheck_settings")
    .select("leaderboard_enabled, certificates_enabled")
    .eq("id", "global")
    .maybeSingle();

  return (
    <AdminSettingsClient
      initialSettings={{
        leaderboard_enabled: data?.leaderboard_enabled ?? true,
        certificates_enabled: data?.certificates_enabled ?? true,
      }}
    />
  );
}
