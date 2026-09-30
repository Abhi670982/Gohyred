"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useUser } from "@clerk/nextjs";
import {
  ArrowRight,
  Award,
  BadgeCheck,
  Clock,
  FileCheck2,
  ListChecks,
  Play,
  Target,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SkillLogo } from "@/components/skillcheck/skill-logo";
import type { TestSummaryDTO } from "@/lib/skillcheck/types";
import { cn } from "@/lib/utils";

interface MeSummary {
  authenticated: boolean;
  verified_skills?: { skill_name: string; best_percentage: number; verified: boolean }[];
  certificates?: number;
  completed?: number;
  streak?: number;
}

const difficultyStyles: Record<string, string> = {
  Beginner: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  Intermediate: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  Advanced: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
};

export function SkillCheckLandingClient({
  tests,
  error,
}: {
  tests: TestSummaryDTO[];
  categories?: string[];
  error: boolean;
}) {
  const { isSignedIn } = useUser();
  const [me, setMe] = useState<MeSummary | null>(null);

  // One bounded request for the signed-in summary; skipped for guests.
  useEffect(() => {
    if (!isSignedIn) return;
    let cancelled = false;
    fetch("/api/skillcheck/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => !cancelled && setMe(d))
      .catch(() => !cancelled && setMe({ authenticated: false }));
    return () => {
      cancelled = true;
    };
  }, [isSignedIn]);

  const cards: { label: string; value: string | number | null; icon: React.ElementType }[] =
    me?.authenticated
      ? [
          { label: "Available Tests", value: tests.length || null, icon: ListChecks },
          { label: "Completed", value: me.completed || null, icon: Target },
          { label: "Certificates", value: me.certificates || null, icon: FileCheck2 },
          { label: "Current Streak", value: me.streak ? `${me.streak}d` : null, icon: Award },
        ]
      : [];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-7 space-y-8">
      {/* Hero — balanced two-column, compact */}
      <section className="rounded-2xl border bg-card px-6 py-8 sm:px-9 sm:py-9">
        <div className="grid items-center gap-8 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <Badge variant="outline" className="mb-3 text-primary border-primary/30">
              SkillCheck
            </Badge>
            <h1 className="text-2xl sm:text-[1.75rem] font-semibold leading-snug tracking-tight text-foreground">
              Prove Your Skills.
              <br />
              Get Certified. Get Hired.
            </h1>
            <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground">
              Timed assessments built around real interview content. Earn verified
              certificates and showcase them on your Gohyred profile.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <Button asChild>
                <Link href="/skillcheck/tests">
                  <Play className="mr-2 h-4 w-4" /> Explore SkillChecks
                </Link>
              </Button>
              <Button asChild variant="outline">
                <a href="#how-it-works">How It Works</a>
              </Button>
            </div>
          </div>

          {/* Subtle supporting visual: a real test card preview, not decoration */}
          {tests[0] && (
            <div className="hidden lg:block">
              <div className="rounded-xl border bg-background p-4 shadow-sm">
                <div className="flex items-center gap-3">
                  <SkillLogo name={tests[0].skill.name} slug={tests[0].skill.slug} className="h-10 w-10" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{tests[0].skill.name}</p>
                    <p className="text-xs text-muted-foreground">SkillCheck</p>
                  </div>
                  <Badge
                    variant="outline"
                    className={cn("ml-auto border-transparent text-xs", difficultyStyles[tests[0].difficulty])}
                  >
                    {tests[0].difficulty}
                  </Badge>
                </div>
                <div className="mt-4 flex items-center gap-4 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <ListChecks className="h-3.5 w-3.5" /> {tests[0].question_count} Questions
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" /> {Math.round(tests[0].duration_seconds / 60)} Minutes
                  </span>
                </div>
                <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full w-2/3 rounded-full bg-primary" />
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Question 13 of {tests[0].question_count}
                </p>
              </div>
              <p className="mt-2 text-center text-[11px] text-muted-foreground">
                A timed SkillCheck in progress
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Real-data summary row (hidden entirely for guests; values hidden when empty) */}
      {me?.authenticated && (
        <section aria-label="Your progress" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {cards.map(({ label, value, icon: Icon }) => (
            <Card key={label} className="border">
              <CardContent className="flex items-center gap-3 p-3.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">{label}</p>
                  {value === null ? (
                    <Skeleton className="mt-1 h-4 w-8" />
                  ) : (
                    <p className="text-sm font-semibold tabular-nums">{value}</p>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </section>
      )}

      {/* How It Works — exactly 3 concise steps */}
      <section id="how-it-works" aria-label="How SkillCheck works">
        <h2 className="text-base font-semibold tracking-tight">How It Works</h2>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
          {[
            { icon: ListChecks, title: "Take the Test", body: "Complete a timed SkillCheck." },
            { icon: Target, title: "Get Your Score", body: "See your result instantly." },
            { icon: BadgeCheck, title: "Get Certified", body: "Earn a verified certificate when eligible." },
          ].map(({ icon: Icon, title, body }, i) => (
            <Card key={title} className="border">
              <CardContent className="flex items-start gap-3 p-4">
                <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {i + 1}. {title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{body}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* Featured SkillChecks — compact logo-led cards */}
      <section aria-label="Featured SkillChecks">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold tracking-tight">Featured SkillChecks</h2>
          <Link
            href="/skillcheck/tests"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            View all <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {error ? (
          <Card className="mt-3 border">
            <CardContent className="p-8 text-center text-sm text-muted-foreground">
              SkillCheck is temporarily unavailable. Please try again shortly.
            </CardContent>
          </Card>
        ) : tests.length === 0 ? (
          <Card className="mt-3 border border-dashed">
            <CardContent className="p-10 text-center">
              <ListChecks className="mx-auto h-7 w-7 text-muted-foreground/50" />
              <p className="mt-3 text-sm font-medium">No SkillChecks available yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                New assessments are being prepared. Check back soon.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tests.slice(0, 6).map((t) => (
              <Card key={t.id} className="group border transition-shadow hover:shadow-md">
                <CardContent className="flex h-full flex-col p-4.5">
                  <div className="flex items-center gap-3">
                    <SkillLogo name={t.skill.name} slug={t.skill.slug} className="h-10 w-10" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold leading-tight">{t.skill.name}</p>
                      <p className="text-xs text-muted-foreground">SkillCheck</p>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn("border-transparent flex-shrink-0 text-xs", difficultyStyles[t.difficulty])}
                    >
                      {t.difficulty}
                    </Badge>
                  </div>
                  <div className="mt-3.5 flex items-center gap-4 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <ListChecks className="h-3.5 w-3.5" /> {t.question_count} Questions
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" /> {Math.round(t.duration_seconds / 60)} Minutes
                    </span>
                  </div>
                  <div className="mt-3.5 flex-1" />
                  <Button asChild size="sm" className="w-full">
                    <Link href={`/skillcheck/tests/${t.slug}`}>
                      Start Test <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
