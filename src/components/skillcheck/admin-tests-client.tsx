"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus, Power } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

interface TestRow {
  id: string;
  slug: string;
  title: string;
  difficulty: string;
  duration_seconds: number;
  question_count: number;
  passing_score: number;
  max_attempts: number;
  retake_cooldown_hours: number;
  status: "draft" | "published" | "archived";
  skill: { id: string; name: string } | null;
}

interface SkillRow {
  id: string;
  name: string;
  status: string;
}

const statusStyles: Record<string, string> = {
  published: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  draft: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  archived: "bg-muted text-muted-foreground",
};

const emptyForm = {
  skill_id: "",
  title: "",
  description: "",
  difficulty: "Intermediate",
  duration_seconds: 1200,
  question_count: 20,
  passing_score: 70,
  max_attempts: 3,
  retake_cooldown_hours: 24,
  instructions: "",
};

export function AdminTestsClient({
  initialTests,
  skills,
}: {
  initialTests: TestRow[];
  skills: SkillRow[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<TestRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setCreating(true);
  }
  function openEdit(t: TestRow) {
    setEditing(t);
    setForm({
      skill_id: t.skill?.id ?? "",
      title: t.title,
      description: "",
      difficulty: t.difficulty,
      duration_seconds: t.duration_seconds,
      question_count: t.question_count,
      passing_score: t.passing_score,
      max_attempts: t.max_attempts,
      retake_cooldown_hours: t.retake_cooldown_hours,
      instructions: "",
    });
    setCreating(true);
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const url = "/api/admin/skillcheck/tests";
      const res = await fetch(url, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing ? { id: editing.id, ...form } : form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Save failed");
        return;
      }
      setCreating(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function setStatus(t: TestRow, status: TestRow["status"]) {
    await fetch("/api/admin/skillcheck/tests", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: t.id, status }),
    });
    router.refresh();
  }

  const field = "grid gap-1.5";

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={openCreate}>
          <Plus className="mr-2 h-4 w-4" /> New Test
        </Button>
      </div>

      {initialTests.length === 0 ? (
        <Card className="border border-dashed">
          <CardContent className="p-10 text-center text-sm text-muted-foreground">
            No tests yet. Create the first SkillCheck test to get started.
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Test</th>
                <th className="px-4 py-3 font-medium">Skill</th>
                <th className="px-4 py-3 font-medium">Duration</th>
                <th className="px-4 py-3 font-medium">Questions</th>
                <th className="px-4 py-3 font-medium">Pass</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {initialTests.map((t) => (
                <tr key={t.id} className="border-b last:border-0">
                  <td className="px-4 py-3">
                    <p className="font-medium">{t.title}</p>
                    <p className="text-xs text-muted-foreground">{t.difficulty}</p>
                  </td>
                  <td className="px-4 py-3">{t.skill?.name ?? "—"}</td>
                  <td className="px-4 py-3 tabular-nums">{Math.round(t.duration_seconds / 60)}m</td>
                  <td className="px-4 py-3 tabular-nums">{t.question_count}</td>
                  <td className="px-4 py-3 tabular-nums">{t.passing_score}%</td>
                  <td className="px-4 py-3">
                    <Badge variant="outline" className={cn("border-transparent", statusStyles[t.status])}>
                      {t.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => openEdit(t)} aria-label={`Edit ${t.title}`}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      {t.status !== "published" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setStatus(t, "published")}
                          disabled={t.skill === null}
                        >
                          <Power className="mr-1 h-3.5 w-3.5" /> Publish
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => setStatus(t, "draft")}>
                          Unpublish
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Test" : "New Test"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className={field}>
              <Label htmlFor="t-skill">Skill</Label>
              <Select
                value={form.skill_id}
                onValueChange={(v) => setForm((f) => ({ ...f, skill_id: v }))}
              >
                <SelectTrigger id="t-skill">
                  <SelectValue placeholder="Select a skill" />
                </SelectTrigger>
                <SelectContent>
                  {skills.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className={field}>
              <Label htmlFor="t-title">Title</Label>
              <Input
                id="t-title"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="e.g. SQL SkillCheck"
              />
            </div>
            {!editing && (
              <>
                <div className={field}>
                  <Label htmlFor="t-desc">Description</Label>
                  <Textarea
                    id="t-desc"
                    rows={2}
                    value={form.description}
                    onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  />
                </div>
                <div className={field}>
                  <Label htmlFor="t-instr">Instructions (one per line)</Label>
                  <Textarea
                    id="t-instr"
                    rows={3}
                    value={form.instructions}
                    onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))}
                  />
                </div>
              </>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className={field}>
                <Label>Difficulty</Label>
                <Select
                  value={form.difficulty}
                  onValueChange={(v) => setForm((f) => ({ ...f, difficulty: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["Beginner", "Intermediate", "Advanced"].map((d) => (
                      <SelectItem key={d} value={d}>{d}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className={field}>
                <Label htmlFor="t-duration">Duration (minutes)</Label>
                <Input
                  id="t-duration"
                  type="number"
                  min={1}
                  value={form.duration_seconds / 60}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, duration_seconds: Number(e.target.value) * 60 }))
                  }
                />
              </div>
              <div className={field}>
                <Label htmlFor="t-qcount">Question Count</Label>
                <Input
                  id="t-qcount"
                  type="number"
                  min={1}
                  value={form.question_count}
                  onChange={(e) => setForm((f) => ({ ...f, question_count: Number(e.target.value) }))}
                />
              </div>
              <div className={field}>
                <Label htmlFor="t-pass">Passing Score (%)</Label>
                <Input
                  id="t-pass"
                  type="number"
                  min={1}
                  max={100}
                  value={form.passing_score}
                  onChange={(e) => setForm((f) => ({ ...f, passing_score: Number(e.target.value) }))}
                />
              </div>
              <div className={field}>
                <Label htmlFor="t-max">Max Attempts</Label>
                <Input
                  id="t-max"
                  type="number"
                  min={1}
                  value={form.max_attempts}
                  onChange={(e) => setForm((f) => ({ ...f, max_attempts: Number(e.target.value) }))}
                />
              </div>
              <div className={field}>
                <Label htmlFor="t-cool">Retake Cooldown (hours)</Label>
                <Input
                  id="t-cool"
                  type="number"
                  min={0}
                  value={form.retake_cooldown_hours}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, retake_cooldown_hours: Number(e.target.value) }))
                  }
                />
              </div>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setCreating(false)} disabled={saving}>
                Cancel
              </Button>
              <Button onClick={save} disabled={saving || !form.title || !form.skill_id}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editing ? "Save changes" : "Create test"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
