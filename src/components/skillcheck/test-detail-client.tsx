"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useUser } from "@clerk/nextjs";
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  FileCheck2,
  ListChecks,
  Loader2,
  Play,
  RefreshCw,
  Target,
  Trophy,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SkillLogo } from "@/components/skillcheck/skill-logo";
import type { TestDetailDTO } from "@/lib/skillcheck/types";
import { formatRemainingSeconds } from "@/lib/skillcheck/policy-format";
import { cn } from "@/lib/utils";

const difficultyStyles: Record<string, string> = {
  Beginner: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  Intermediate: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  Advanced: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
};

export function TestDetailClient({ test }: { test: TestDetailDTO }) {
  const router = useRouter();
  const { isSignedIn } = useUser();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Live cooldown countdown ticks down from the server-provided remaining
  // seconds; when it reaches zero the eligibility is re-checked on next render
  // of the button (server remains authoritative on click).
  const [cooldownRemaining, setCooldownRemaining] = useState<number>(
    test.policy?.cooldown_active ? test.policy.cooldown_remaining_seconds : 0
  );
  const cooldownTicking = cooldownRemaining > 0;
  useEffect(() => {
    if (!cooldownTicking) return;
    const t = setInterval(() => {
      setCooldownRemaining((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownTicking]);

  const policy = test.policy ?? null;
  const cooldownLive = cooldownRemaining > 0;

  async function startTest() {
    setError(null);
    if (!isSignedIn) {
      router.push(`/sign-in?redirect_url=/skillcheck/tests/${test.slug}`);
      return;
    }
    setStarting(true);
    try {
      const res = await fetch(`/api/skillcheck/tests/${test.slug}`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.attempt_id) {
        router.push(`/skillcheck/attempt/${data.attempt_id}`);
        return;
      }
      if (res.status === 401) {
        router.push(`/sign-in?redirect_url=/skillcheck/tests/${test.slug}`);
        return;
      }
      // Structured policy blocks → professional inline messages.
      if (data?.reason === "COOLDOWN_ACTIVE" && typeof data.remainingSeconds === "number") {
        setError(`Your next attempt is available in ${formatRemainingSeconds(data.remainingSeconds)}.`);
        setCooldownRemaining(data.remainingSeconds);
        return;
      }
      if (data?.reason === "ATTEMPT_LIMIT_REACHED") {
        setError(
          `All ${data.attemptsAllowed ?? policy?.attempts_allowed ?? ""} attempts have been used. Retake is unavailable.`
        );
        return;
      }
      if (data?.reason === "ACTIVE_ATTEMPT_EXISTS") {
        setError("An active attempt is already in progress. Resume it.");
        return;
      }
      if (data?.reason === "TEST_UNAVAILABLE") {
        setError("This test is not currently available.");
        return;
      }
      setError(data?.error ?? "Could not start the test. Please try again.");
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setStarting(false);
    }
  }

  const minutes = Math.round(test.duration_seconds / 60);
  const stats: { icon: React.ElementType; label: string; value: string }[] = [
    { icon: ListChecks, label: "Questions", value: String(test.question_count) },
    { icon: Clock, label: "Duration", value: `${minutes} min` },
    { icon: Target, label: "Passing Score", value: `${test.passing_score}%` },
  ];
  // Real data only: attempts metric appears solely when the DB has attempts.
  if (test.stats.attempt_count) {
    stats.push({ icon: Users, label: "Attempts", value: String(test.stats.attempt_count) });
  }

  // Effective per-user state (server-computed; rendered verbatim).
  const attemptsAllowed = policy?.attempts_allowed ?? test.max_attempts;
  const attemptsUsed = policy?.attempts_used ?? 0;
  const exhausted = policy ? attemptsUsed >= attemptsAllowed : false;
  const hasActive = policy?.has_active_attempt ?? false;
  const blocked = policy ? !policy.retake_allowed && !hasActive : false;

  const retakeLabel = !policy
    ? null
    : hasActive
      ? "Attempt in progress"
      : exhausted
        ? "Retake unavailable"
        : cooldownLive
          ? `Retake available in ${formatRemainingSeconds(cooldownRemaining)}`
          : policy.retake_allowed
            ? "Retake available now"
            : "Retake unavailable";

  return (
    <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 py-7">
      <Link
        href="/skillcheck/tests"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> All SkillChecks
      </Link>

      {/* Header — logo-led, compact */}
      <header className="mt-4 flex flex-wrap items-start gap-4">
        <SkillLogo name={test.skill.name} slug={test.skill.slug} className="h-12 w-12 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">SkillCheck</p>
          <h1 className="mt-0.5 text-xl font-semibold tracking-tight">{test.title}</h1>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="text-xs">{test.skill.name}</Badge>
              <Badge variant="outline" className={cn("border-transparent text-xs", difficultyStyles[test.difficulty])}>
                {test.difficulty}
              </Badge>
            </div>
          </div>
        </div>
      </header>

      {/* Compact stat strip */}
      <section aria-label="Test overview" className="mt-5 flex flex-wrap gap-2.5">
        {stats.map(({ icon: Icon, label, value }) => (
          <div
            key={label}
            className="flex flex-1 min-w-[130px] items-center gap-2.5 rounded-xl border bg-card px-3.5 py-2.5"
          >
            <Icon className="h-4 w-4 flex-shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="text-[11px] leading-tight text-muted-foreground">{label}</p>
              <p className="text-sm font-semibold tabular-nums leading-tight">{value}</p>
            </div>
          </div>
        ))}
      </section>

      {test.description && (
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {test.description}
        </p>
      )}

      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_280px]">
        <div className="space-y-4">
          {test.topics.length > 0 && (
            <Card className="border">
              <CardHeader className="pb-1.5 pt-4">
                <CardTitle className="text-sm">Test Topics</CardTitle>
              </CardHeader>
              <CardContent className="pb-4">
                <div className="flex flex-wrap gap-1.5">
                  {test.topics.map((topic) => (
                    <Badge key={topic} variant="secondary" className="font-normal text-xs">
                      {topic}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {test.instructions && (
            <Card className="border">
              <CardHeader className="pb-1.5 pt-4">
                <CardTitle className="text-sm">Instructions</CardTitle>
              </CardHeader>
              <CardContent className="pb-4">
                <ul className="list-disc space-y-1 pl-4.5 text-sm leading-relaxed text-muted-foreground">
                  {test.instructions.split("\n").filter(Boolean).map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Start panel — CTA dominant, compact meta */}
        <div className="space-y-3">
          <Card className="border">
            <CardContent className="p-4 space-y-3.5">
              {hasActive && policy?.active_attempt_id ? (
                <Button size="lg" className="w-full" asChild>
                  <a href={`/skillcheck/attempt/${policy.active_attempt_id}`}>
                    <Play className="mr-2 h-4 w-4" />
                    Resume Attempt
                  </a>
                </Button>
              ) : (
                <Button
                  size="lg"
                  className="w-full"
                  onClick={startTest}
                  disabled={starting || (blocked && !cooldownLive)}
                >
                  {starting ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="mr-2 h-4 w-4" />
                  )}
                  {starting
                    ? "Preparing..."
                    : attemptsUsed > 0 && !blocked
                      ? "Retake Test"
                      : "Start Test"}
                </Button>
              )}
              {error && (
                <p className="flex items-start gap-2 rounded-lg bg-destructive/10 p-2.5 text-xs leading-relaxed text-destructive">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                  {error}
                </p>
              )}
              <dl className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <dt className="flex items-center gap-1.5 text-muted-foreground">
                    <RefreshCw className="h-3 w-3" /> Attempts
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {attemptsUsed} / {attemptsAllowed} used
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="flex items-center gap-1.5 text-muted-foreground">
                    <Clock className="h-3 w-3" /> Retake
                  </dt>
                  <dd className={cn("font-medium", cooldownLive && "text-muted-foreground")}>
                    {retakeLabel ?? `${test.retake_cooldown_hours}h cooldown`}
                  </dd>
                </div>
                {test.certificate_enabled && (
                  <div className="flex items-center justify-between">
                    <dt className="flex items-center gap-1.5 text-muted-foreground">
                      <FileCheck2 className="h-3 w-3" /> Certificate
                    </dt>
                    <dd className="font-medium">On passing</dd>
                  </div>
                )}
                {test.leaderboard_enabled && (
                  <div className="flex items-center justify-between">
                    <dt className="flex items-center gap-1.5 text-muted-foreground">
                      <Trophy className="h-3 w-3" /> Leaderboard
                    </dt>
                    <dd className="font-medium">Enabled</dd>
                  </div>
                )}
              </dl>
            </CardContent>
          </Card>

          <p className="px-0.5 text-[11px] leading-relaxed text-muted-foreground">
            The timer starts when the test begins and keeps running on the server —
            refreshing won&apos;t pause it or reshuffle your questions.
          </p>
        </div>
      </div>
    </div>
  );
}
