"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Loader2, Pencil, Plus, Power } from "lucide-react";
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
import { SkillLogo } from "@/components/skillcheck/skill-logo";
import { cn } from "@/lib/utils";

interface SkillRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string;
  icon: string | null;
  status: "active" | "inactive";
  sort_order: number;
}

const CATEGORIES = [
  "Programming",
  "Frontend",
  "Backend",
  "Data & ML",
  "Core CS",
  "Tools & Others",
];

const emptyForm = {
  name: "",
  description: "",
  category: "Programming",
  status: "active" as "active" | "inactive",
};

export function AdminSkillsClient({ initialSkills }: { initialSkills: SkillRow[] }) {
  const router = useRouter();
  const [skills, setSkills] = useState(initialSkills);
  const [dialog, setDialog] = useState(false);
  const [editing, setEditing] = useState<SkillRow | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setError(null);
    setDialog(true);
  }
  function openEdit(s: SkillRow) {
    setEditing(s);
    setForm({
      name: s.name,
      description: s.description ?? "",
      category: s.category,
      status: s.status,
    });
    setError(null);
    setDialog(true);
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/skillcheck/skills", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing ? { id: editing.id, ...form } : form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Save failed");
        return;
      }
      setDialog(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(s: SkillRow) {
    const status = s.status === "active" ? "inactive" : "active";
    setSkills((prev) => prev.map((x) => (x.id === s.id ? { ...x, status } : x)));
    await fetch("/api/admin/skillcheck/skills", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: s.id, status }),
    });
    router.refresh();
  }

  /** Reorder by swapping sort_order with the adjacent visible skill. */
  async function move(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= skills.length) return;
    const a = skills[index];
    const b = skills[target];
    const nextMax = Math.max(...skills.map((s) => s.sort_order)) + 10;
    // Optimistic local update
    setSkills((prev) => {
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
    // Persist via two PATCHes (API supports sort_order); use distinct temp values
    // to avoid a unique collision is unnecessary — sort_order is not unique.
    await Promise.all([
      fetch("/api/admin/skillcheck/skills", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: a.id, sort_order: b.sort_order }),
      }),
      fetch("/api/admin/skillcheck/skills", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: b.id, sort_order: a.sort_order }),
      }),
    ]);
    void nextMax;
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={openCreate}>
          <Plus className="mr-2 h-4 w-4" /> New Skill
        </Button>
      </div>

      {skills.length === 0 ? (
        <Card className="border border-dashed">
          <CardContent className="p-10 text-center text-sm text-muted-foreground">
            No skills yet. Create a skill, then add tests and questions to it.
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Skill</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Slug</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {skills.map((s, i) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <SkillLogo name={s.name} slug={s.slug} className="h-8 w-8" />
                      <div className="min-w-0">
                        <p className="font-medium">{s.name}</p>
                        {s.description && (
                          <p className="truncate text-xs text-muted-foreground">{s.description}</p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">{s.category}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{s.slug}</td>
                  <td className="px-4 py-3">
                    <Badge
                      variant="outline"
                      className={cn(
                        "border-transparent",
                        s.status === "active"
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          : "bg-muted text-muted-foreground"
                      )}
                    >
                      {s.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => move(i, -1)}
                        disabled={i === 0}
                        aria-label={`Move ${s.name} up`}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => move(i, 1)}
                        disabled={i === skills.length - 1}
                        aria-label={`Move ${s.name} down`}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => openEdit(s)} aria-label={`Edit ${s.name}`}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => toggleStatus(s)}
                        aria-label={s.status === "active" ? `Deactivate ${s.name}` : `Activate ${s.name}`}
                      >
                        <Power
                          className={cn(
                            "h-3.5 w-3.5",
                            s.status === "active" ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                          )}
                        />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={dialog} onOpenChange={setDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Skill" : "New Skill"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="grid gap-1.5">
              <Label htmlFor="s-name">Name</Label>
              <Input
                id="s-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. SQL"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="s-cat">Category</Label>
              <Select
                value={form.category}
                onValueChange={(v) => setForm((f) => ({ ...f, category: v }))}
              >
                <SelectTrigger id="s-cat"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="s-desc">Description (optional)</Label>
              <Textarea
                id="s-desc"
                rows={2}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setDialog(false)} disabled={saving}>
                Cancel
              </Button>
              <Button onClick={save} disabled={saving || !form.name.trim()}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editing ? "Save" : "Create"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
