"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  Copy,
  FileJson,
  Loader2,
  Pencil,
  Plus,
  Search,
} from "lucide-react";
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

interface TestOpt {
  id: string;
  title: string;
  question_count: number;
  status: string;
}

interface QuestionRow {
  id: string;
  question_text: string;
  difficulty: string;
  topic: string | null;
  options: { key: string; text: string }[];
  correct_key: string;
  explanation: string | null;
  status: string;
  test: { title: string } | null;
}

const emptyForm = {
  question_text: "",
  difficulty: "Intermediate",
  topic: "",
  options: ["", "", "", ""],
  correct_key: "A",
  explanation: "",
};

export function AdminQuestionsClient({ tests }: { tests: TestOpt[] }) {
  const [testId, setTestId] = useState<string>(tests[0]?.id ?? "all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<QuestionRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [dialog, setDialog] = useState<null | "edit" | "import">(null);
  const [editing, setEditing] = useState<QuestionRow | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [importText, setImportText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const firstLoad = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page) });
    if (testId !== "all") params.set("test_id", testId);
    if (search.trim()) params.set("q", search.trim());
    try {
      const res = await fetch(`/api/admin/skillcheck/questions?${params}`);
      const data = await res.json().catch(() => ({}));
      setRows(data.questions ?? []);
      setTotal(data.total ?? 0);
    } finally {
      setLoading(false);
    }
  }, [testId, search, page]);

  useEffect(() => {
    if (firstLoad.current && tests.length === 0) {
      firstLoad.current = false;
      setRows([]);
      return;
    }
    load();
  }, [load, tests.length]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setError(null);
    setDialog("edit");
  }
  function openEdit(q: QuestionRow) {
    setEditing(q);
    setForm({
      question_text: q.question_text,
      difficulty: q.difficulty,
      topic: q.topic ?? "",
      options: q.options.map((o) => o.text),
      correct_key: q.correct_key,
      explanation: q.explanation ?? "",
    });
    setError(null);
    setDialog("edit");
  }

  async function saveQuestion() {
    setBusy(true);
    setError(null);
    try {
      const payload = editing
        ? {
            id: editing.id,
            question_text: form.question_text,
            difficulty: form.difficulty,
            topic: form.topic,
            options: form.options.map((text, i) => ({ key: ["A", "B", "C", "D"][i], text })),
            correct_key: form.correct_key,
            explanation: form.explanation,
          }
        : {
            test_id: testId !== "all" ? testId : tests[0]?.id,
            ...form,
            options: form.options.map((text, i) => ({ key: ["A", "B", "C", "D"][i], text })),
          };
      const res = await fetch("/api/admin/skillcheck/questions", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Save failed");
        return;
      }
      setDialog(null);
      load();
    } finally {
      setBusy(false);
    }
  }

  async function importJson() {
    setBusy(true);
    setError(null);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(importText);
      } catch {
        setError("Invalid JSON");
        return;
      }
      const questions = Array.isArray(parsed) ? parsed : (parsed as any)?.questions;
      if (!Array.isArray(questions)) {
        setError('Expected an array of questions or { "questions": [...] }');
        return;
      }
      const res = await fetch("/api/admin/skillcheck/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          test_id: testId !== "all" ? testId : tests[0]?.id,
          questions,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          data.details?.length
            ? `${data.error}: ${data.details.slice(0, 3).join("; ")}`
            : data.error ?? "Import failed"
        );
        return;
      }
      setNotice(`Imported ${data.imported} questions`);
      setImportText("");
      setDialog(null);
      load();
    } finally {
      setBusy(false);
    }
  }

  async function duplicate(q: QuestionRow) {
    await fetch("/api/admin/skillcheck/questions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: q.id, duplicate: true }),
    });
    load();
  }

  async function archive(q: QuestionRow) {
    await fetch("/api/admin/skillcheck/questions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: q.id, status: "archived" }),
    });
    load();
  }

  const pages = Math.max(1, Math.ceil(total / 25));

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={testId}
          onValueChange={(v) => {
            setTestId(v);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-[230px]" aria-label="Filter by test">
            <SelectValue placeholder="All tests" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All tests</SelectItem>
            {tests.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative flex-1 min-w-[180px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search questions..."
            className="pl-9"
            aria-label="Search questions"
          />
        </div>
        <Button variant="outline" onClick={() => { setError(null); setDialog("import"); }}>
          <FileJson className="mr-2 h-4 w-4" /> Import JSON
        </Button>
        <Button onClick={openCreate} disabled={tests.length === 0}>
          <Plus className="mr-2 h-4 w-4" /> New Question
        </Button>
      </div>

      {notice && (
        <p className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">
          {notice}
        </p>
      )}

      {/* List */}
      {rows === null && loading ? (
        <Card className="border"><CardContent className="p-8 text-center text-sm text-muted-foreground">Loading…</CardContent></Card>
      ) : !rows?.length ? (
        <Card className="border border-dashed">
          <CardContent className="p-10 text-center">
            <p className="text-sm font-medium">No questions have been added yet.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {tests.length === 0
                ? "Create a test first, then add questions to its bank."
                : "Add questions individually or import them as JSON."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {rows.map((q) => (
            <Card key={q.id} className="border">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="line-clamp-2 text-sm font-medium">{q.question_text}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <Badge variant="secondary" className="font-normal">{q.test?.title ?? "—"}</Badge>
                      <Badge variant="outline" className="font-normal">{q.difficulty}</Badge>
                      {q.topic && <span>· {q.topic}</span>}
                      {q.status !== "active" && (
                        <Badge variant="outline" className="font-normal text-muted-foreground">{q.status}</Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-shrink-0 gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openEdit(q)} aria-label="Edit question">
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => duplicate(q)} aria-label="Duplicate question">
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => archive(q)} aria-label="Archive question">
                      <Archive className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
          {pages > 1 && (
            <div className="flex items-center justify-between pt-1">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
              >
                Previous
              </Button>
              <span className="text-xs text-muted-foreground tabular-nums">
                Page {page} of {pages} · {total} questions
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPage((p) => Math.min(pages, p + 1))}
                disabled={page >= pages}
              >
                Next
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Create/Edit dialog */}
      <Dialog open={dialog === "edit"} onOpenChange={(v) => !v && setDialog(null)}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Question" : "New Question"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-1.5">
              <Label htmlFor="q-text">Question</Label>
              <Textarea
                id="q-text"
                rows={3}
                value={form.question_text}
                onChange={(e) => setForm((f) => ({ ...f, question_text: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Difficulty</Label>
                <Select value={form.difficulty} onValueChange={(v) => setForm((f) => ({ ...f, difficulty: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["Beginner", "Intermediate", "Advanced"].map((d) => (
                      <SelectItem key={d} value={d}>{d}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="q-topic">Topic</Label>
                <Input
                  id="q-topic"
                  value={form.topic}
                  onChange={(e) => setForm((f) => ({ ...f, topic: e.target.value }))}
                  placeholder="e.g. Joins"
                />
              </div>
            </div>
            <div className="grid gap-2.5">
              <Label>Options (mark the correct one)</Label>
              {form.options.map((opt, i) => {
                const key = ["A", "B", "C", "D"][i];
                return (
                  <div key={key} className="flex items-center gap-2">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={form.correct_key === key}
                      aria-label={`Mark option ${key} correct`}
                      onClick={() => setForm((f) => ({ ...f, correct_key: key }))}
                      className={cn(
                        "flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                        form.correct_key === key
                          ? "border-primary bg-primary text-primary-foreground"
                          : "text-muted-foreground"
                      )}
                    >
                      {key}
                    </button>
                    <Input
                      value={opt}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          options: f.options.map((o, j) => (j === i ? e.target.value : o)),
                        }))
                      }
                      placeholder={`Option ${key}`}
                      aria-label={`Option ${key} text`}
                    />
                  </div>
                );
              })}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="q-expl">Explanation (optional)</Label>
              <Textarea
                id="q-expl"
                rows={2}
                value={form.explanation}
                onChange={(e) => setForm((f) => ({ ...f, explanation: e.target.value }))}
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
              <Button
                onClick={saveQuestion}
                disabled={busy || !form.question_text || form.options.some((o) => !o.trim())}
              >
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editing ? "Save" : "Add question"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Import dialog */}
      <Dialog open={dialog === "import"} onOpenChange={(v) => !v && setDialog(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Import Questions (JSON)</DialogTitle>
          </DialogHeader>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Array of objects:{" "}
            <code className="rounded bg-muted px-1 py-0.5">
              {"{ question_text, difficulty, topic, options: [4 strings], correct_key: \"A\"-\"D\", explanation }"}
            </code>
            . All entries are validated before saving.
          </p>
          <Textarea
            rows={10}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            className="font-mono text-xs"
            aria-label="JSON import payload"
          />
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
            <Button onClick={importJson} disabled={busy || !importText.trim()}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Validate & Import
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
