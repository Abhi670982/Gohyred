"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Award, Trophy } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";

interface Settings {
  leaderboard_enabled: boolean;
  certificates_enabled: boolean;
}

export function AdminSettingsClient({ initialSettings }: { initialSettings: Settings }) {
  const router = useRouter();
  const [settings, setSettings] = useState(initialSettings);
  const [saving, setSaving] = useState<string | null>(null);

  async function toggle(key: keyof Settings, value: boolean) {
    setSettings((s) => ({ ...s, [key]: value }));
    setSaving(key);
    try {
      const res = await fetch("/api/admin/skillcheck/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: value }),
      });
      if (!res.ok) setSettings((s) => ({ ...s, [key]: !value })); // revert on failure
    } catch {
      setSettings((s) => ({ ...s, [key]: !value }));
    } finally {
      setSaving(null);
      router.refresh();
    }
  }

  return (
    <div className="max-w-xl space-y-3">
      <Card className="border">
        <CardHeader className="pb-1.5 pt-4">
          <CardTitle className="text-sm">Global Settings</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pb-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <Trophy className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
              <div>
                <p className="text-sm font-medium">Leaderboard</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Platform-wide switch. Individual tests also have their own leaderboard
                  toggle — both must be on for a test to appear.
                </p>
              </div>
            </div>
            <Switch
              checked={settings.leaderboard_enabled}
              onCheckedChange={(v) => toggle("leaderboard_enabled", v)}
              disabled={saving === "leaderboard_enabled"}
              aria-label="Toggle platform leaderboard"
            />
          </div>

          <div className="flex items-start justify-between gap-4 border-t pt-4">
            <div className="flex items-start gap-3">
              <Award className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
              <div>
                <p className="text-sm font-medium">Certificates</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Platform-wide switch. Individual tests also have their own certificate
                  toggle — both must be on for a certificate to be issued.
                </p>
              </div>
            </div>
            <Switch
              checked={settings.certificates_enabled}
              onCheckedChange={(v) => toggle("certificates_enabled", v)}
              disabled={saving === "certificates_enabled"}
              aria-label="Toggle platform certificates"
            />
          </div>
        </CardContent>
      </Card>

      <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">
        Test-level controls (duration, passing score, attempts, retakes, timers) live in
        the Tests section. Question content lives in the Question Bank.
      </p>
    </div>
  );
}
