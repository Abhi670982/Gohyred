"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ListChecks,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import type { AttemptStateDTO } from "@/lib/skillcheck/types";
import { formatClock } from "@/lib/skillcheck/domain";
import { cn } from "@/lib/utils";

type LoadState =
  | { phase: "loading" }
  | { phase: "error"; message: string; redirect?: string }
  | { phase: "ready" };

export function LiveTestClient({ attemptId }: { attemptId: string }) {
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ phase: "loading" });
  const [attempt, setAttempt] = useState<AttemptStateDTO | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [current, setCurrent] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false); // mobile navigator sheet
  const submitRef = useRef<() => void>(() => {});
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const answersRef = useRef(answers);

  // Keep refs in sync outside of render (React 19 lint rules).
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  // ── Load attempt ONCE. All question navigation afterwards is client-side. ──
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/skillcheck/attempts/${attemptId}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setState({
            phase: "error",
            message:
              data?.code === "not_found"
                ? "This attempt could not be found."
                : data?.error ?? "This attempt is no longer available.",
            redirect: data?.code === "already_submitted" ? "submitted" : undefined,
          });
          return;
        }
        const s = data as AttemptStateDTO;
        if (s.submitted) {
          router.replace(`/skillcheck/attempt/${attemptId}/result`);
          return;
        }
        setAttempt(s);
        setAnswers(s.answers ?? {});
        setRemaining(s.remaining_seconds);
        setState({ phase: "ready" });
      })
      .catch(() => !cancelled && setState({ phase: "error", message: "Network error. Please reload the page." }));
    return () => {
      cancelled = true;
    };
  }, [attemptId, router]);

  const question = attempt?.questions[current];
  const answeredCount = useMemo(
    () => Object.values(answers).filter(Boolean).length,
    [answers]
  );

  // ── Single bounded submit; auto-fires exactly once when the timer hits zero. ──
  const submit = useCallback(async () => {
    if (submitting || !attempt) return;
    setSubmitting(true);
    setConfirmOpen(false);
    setNavOpen(false);
    try {
      const res = await fetch(`/api/skillcheck/attempts/${attemptId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: answersRef.current }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok || data?.code === "already_submitted") {
        router.replace(`/skillcheck/attempt/${attemptId}/result`);
        return;
      }
      setState({
        phase: "error",
        message: data?.error ?? "Could not submit your test. Please try again.",
      });
    } catch {
      setState({ phase: "error", message: "Network error while submitting. Please retry." });
    } finally {
      setSubmitting(false);
    }
  }, [attempt, attemptId, router, submitting]);

  useEffect(() => {
    submitRef.current = () => {
      void submit();
    };
  }, [submit]);

  // Debounced autosave: protects answers across refresh/crash and lets the
  // server score them if the timer expires. Max one call per 8s of inactivity.
  useEffect(() => {
    if (state.phase !== "ready") return;
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => {
      fetch(`/api/skillcheck/attempts/${attemptId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: answersRef.current }),
      }).catch(() => {});
    }, 8000);
    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    };
  }, [answers, state.phase, attemptId]);

  useEffect(() => {
    if (state.phase !== "ready") return;
    const t = setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          clearInterval(t);
          submitRef.current();
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [state.phase]);

  // ── Error / loading states ─────────────────────────────────────────────────
  if (state.phase === "loading") {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-8 space-y-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-2 w-full" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }
  if (state.phase === "error" || !attempt || !question) {
    const submitted = state.phase === "error" && state.redirect === "submitted";
    return (
      <div className="mx-auto w-full max-w-lg px-4 py-20 text-center">
        {submitted ? <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" /> : <AlertTriangle className="mx-auto h-8 w-8 text-amber-500" />}
        <p className="mt-3 text-sm font-medium">
          {submitted ? "This test was already submitted." : state.phase === "error" ? state.message : "Something went wrong."}
        </p>
        <Button className="mt-6" onClick={() => router.push("/skillcheck/tests")}>
          Back to SkillChecks
        </Button>
      </div>
    );
  }

  const total = attempt.questions.length;
  const progressPct = Math.round(((current + 1) / total) * 100);
  const isLast = current === total - 1;
  const selected = answers[question.question_id];

  return (
    /*
     * Single-viewport test shell:
     *  - header strip: title + progress + timer (fixed height)
     *  - main row: question card (left, scrollable if long) + navigator (right, top-aligned)
     *  - controls sit immediately under the question card, never pushed below the fold
     */
    <div className="mx-auto flex h-[calc(100vh-3.5rem)] w-full max-w-6xl flex-col px-4 sm:px-6 py-3.5 pb-[4.5rem] lg:pb-3.5">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold tracking-tight">
            {attempt.test.title}
            <span className="ml-1.5 font-normal text-muted-foreground">({attempt.test.difficulty})</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            Question {current + 1} of {total}
            <span className="mx-1.5 text-border">•</span>
            {answeredCount} answered
          </p>
        </div>
        <div
          aria-live="polite"
          aria-atomic="true"
          className={cn(
            "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm font-semibold tabular-nums",
            remaining <= 60
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "bg-card text-foreground"
          )}
        >
          <Clock className="h-3.5 w-3.5" />
          {formatClock(remaining)}
        </div>
      </div>
      <Progress value={progressPct} className="mt-2 h-1" />

      {/* Main row: question left, navigator right (top-aligned) */}
      <div className="mt-3 grid min-h-0 flex-1 gap-4 lg:grid-cols-[1fr_224px]">
        {/* Question column */}
        <div className="flex min-h-0 flex-col">
          <Card className="flex min-h-0 flex-1 flex-col border">
            <CardContent className="flex min-h-0 flex-1 flex-col p-4.5 sm:p-5">
              {question.topic && (
                <p className="mb-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  {question.topic}
                </p>
              )}
              <p className="whitespace-pre-line text-sm leading-relaxed font-medium">
                {question.text}
              </p>

              {/* Options — compact, equal height, aligned labels A/B/C/D */}
              <div
                className="mt-4 grid content-start gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2 sm:gap-2.5 lg:grid-cols-1"
                role="radiogroup"
                aria-label="Answer options"
              >
                {question.options.map((opt) => {
                  const isSelected = selected === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() =>
                        setAnswers((prev) => ({ ...prev, [question.question_id]: opt.key }))
                      }
                      className={cn(
                        "flex min-h-[46px] items-center gap-3 rounded-lg border p-3 text-left text-sm leading-snug transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1",
                        isSelected
                          ? "border-primary bg-primary/5 ring-1 ring-primary/40"
                          : "hover:border-primary/30 hover:bg-accent/40"
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "flex h-6.5 w-6.5 flex-shrink-0 items-center justify-center rounded-md border text-xs font-semibold",
                          isSelected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "bg-muted/60 text-muted-foreground"
                        )}
                      >
                        {opt.key}
                      </span>
                      <span className="whitespace-pre-line">{opt.text}</span>
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* Controls immediately below the options — visible without scrolling */}
          <div className="mt-3 flex items-center justify-between gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrent((c) => Math.max(0, c - 1))}
              disabled={current === 0}
            >
              <ChevronLeft className="mr-1 h-4 w-4" /> Previous
            </Button>
            {isLast ? (
              <Button size="sm" onClick={() => setConfirmOpen(true)} disabled={submitting}>
                Submit Test
              </Button>
            ) : (
              <Button size="sm" onClick={() => setCurrent((c) => c + 1)}>
                Next <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            )}
          </div>
        </div>

        {/* Navigator — top-right on desktop */}
        <Card className="hidden lg:block border self-start">
          <CardContent className="p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <ListChecks className="h-3.5 w-3.5" /> Question Navigator
            </p>
            <div
              className="mt-2.5 grid grid-cols-5 gap-1.5"
              role="group"
              aria-label="Jump to question"
            >
              {attempt.questions.map((q, i) => {
                const isAnswered = Boolean(answers[q.question_id]);
                const isCurrent = i === current;
                return (
                  <button
                    key={q.question_id}
                    type="button"
                    aria-label={`Question ${i + 1}${isAnswered ? " (answered)" : ""}`}
                    aria-current={isCurrent ? "true" : undefined}
                    onClick={() => setCurrent(i)}
                    className={cn(
                      "relative flex h-8 w-full items-center justify-center rounded-md border text-xs font-medium tabular-nums transition-colors",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                      isCurrent
                        ? "border-primary bg-primary text-primary-foreground"
                        : isAnswered
                          ? "border-primary/30 bg-primary/10 text-primary"
                          : "text-muted-foreground hover:bg-accent/60"
                    )}
                  >
                    {i + 1}
                    {isAnswered && !isCurrent && (
                      <span aria-hidden className="absolute bottom-0.5 h-0.5 w-0.5 rounded-full bg-primary" />
                    )}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 space-y-1 text-[10px] leading-relaxed text-muted-foreground">
              <p><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-primary align-middle" />Current</p>
              <p><span className="mr-1 inline-block h-2 w-2 rounded-sm border border-primary/30 bg-primary/10 align-middle" />Answered</p>
              <p><span className="mr-1 inline-block h-2 w-2 rounded-sm border border-border align-middle" />Not answered</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="mt-3 w-full"
              onClick={() => setConfirmOpen(true)}
              disabled={submitting}
            >
              Submit Test
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Mobile: compact sticky control bar (timer already in header) */}
      <div className="fixed inset-x-0 bottom-14 z-30 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85 lg:hidden">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 py-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8"
            onClick={() => setCurrent((c) => Math.max(0, c - 1))}
            disabled={current === 0}
          >
            <ChevronLeft className="h-4 w-4" />
            <span className="sr-only">Previous question</span>
          </Button>

          <button
            type="button"
            onClick={() => setNavOpen(true)}
            className="flex h-8 items-center gap-1.5 rounded-md border bg-card px-3 text-xs font-medium"
            aria-label={`Open question navigator, question ${current + 1} of ${total}, ${answeredCount} answered`}
          >
            {current + 1} / {total}
            <ListChecks className="h-3.5 w-3.5 text-muted-foreground" />
          </button>

          {isLast ? (
            <Button size="sm" className="h-8" onClick={() => setConfirmOpen(true)} disabled={submitting}>
              Submit
            </Button>
          ) : (
            <Button size="sm" className="h-8" onClick={() => setCurrent((c) => c + 1)}>
              <ChevronRight className="h-4 w-4" />
              <span className="sr-only">Next question</span>
            </Button>
          )}
        </div>
      </div>

      {/* Mobile navigator sheet */}
      {navOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Question navigator"
          className="fixed inset-0 z-50 flex items-end bg-black/50 lg:hidden"
          onClick={() => setNavOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl border bg-background p-5 pb-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-muted" aria-hidden="true" />
            <p className="text-sm font-semibold">Question Navigator</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {answeredCount} of {total} answered
            </p>
            <div className="mt-4 grid grid-cols-5 gap-2" role="group" aria-label="Jump to question">
              {attempt.questions.map((q, i) => {
                const isAnswered = Boolean(answers[q.question_id]);
                const isCurrent = i === current;
                return (
                  <button
                    key={q.question_id}
                    type="button"
                    aria-label={`Question ${i + 1}${isAnswered ? " (answered)" : ""}`}
                    aria-current={isCurrent ? "true" : undefined}
                    onClick={() => {
                      setCurrent(i);
                      setNavOpen(false);
                    }}
                    className={cn(
                      "flex h-10 w-full items-center justify-center rounded-lg border text-sm font-medium tabular-nums",
                      isCurrent
                        ? "border-primary bg-primary text-primary-foreground"
                        : isAnswered
                          ? "border-primary/30 bg-primary/10 text-primary"
                          : "text-muted-foreground"
                    )}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
            <Button
              variant="outline"
              className="mt-5 w-full"
              onClick={() => {
                setNavOpen(false);
                setConfirmOpen(true);
              }}
              disabled={submitting}
            >
              Submit Test
            </Button>
          </div>
        </div>
      )}

      {/* Submit confirmation */}
      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Submit test confirmation"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => !submitting && setConfirmOpen(false)}
        >
          <Card className="w-full max-w-sm border" onClick={(e) => e.stopPropagation()}>
            <CardContent className="p-5 text-center">
              <p className="text-sm font-semibold">Submit your test?</p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                You answered {answeredCount} of {total} questions.
                {answeredCount < total && " Unanswered questions are scored as incorrect."}
              </p>
              <div className="mt-4 flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => setConfirmOpen(false)}
                  disabled={submitting}
                >
                  Keep working
                </Button>
                <Button className="flex-1" onClick={() => submit()} disabled={submitting}>
                  {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Submit
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
