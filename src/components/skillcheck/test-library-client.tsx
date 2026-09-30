"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Clock, ListChecks, Search, SearchX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SkillLogo } from "@/components/skillcheck/skill-logo";
import type { TestSummaryDTO } from "@/lib/skillcheck/types";
import { cn } from "@/lib/utils";

const difficultyStyles: Record<string, string> = {
  Beginner: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  Intermediate: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  Advanced: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
};

const difficulties = ["All", "Beginner", "Intermediate", "Advanced"] as const;

export function TestLibraryClient({
  tests,
  categories,
  error,
}: {
  tests: TestSummaryDTO[];
  categories: string[];
  error: boolean;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [difficulty, setDifficulty] = useState<(typeof difficulties)[number]>("All");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tests.filter((t) => {
      if (category !== "All" && t.skill.category !== category) return false;
      if (difficulty !== "All" && t.difficulty !== difficulty) return false;
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.skill.name.toLowerCase().includes(q) &&
        !(t.description ?? "").toLowerCase().includes(q)
      )
        return false;
      return true;
    });
  }, [tests, query, category, difficulty]);

  const chip =
    "rounded-full border px-3 py-1.5 text-sm transition-colors min-h-[34px]";
  const chipActive = "border-primary/40 bg-primary/10 text-primary font-medium";

  return (
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-7">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">SkillCheck</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Explore all SkillChecks. Pass to earn a verified certificate.
        </p>
      </header>

      {/* Filters */}
      <div className="mt-5 space-y-2.5">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search for a skill..."
            aria-label="Search tests"
            className="h-9 pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Category filter">
          {["All", ...categories].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              aria-pressed={category === c}
              className={cn(chip, category === c ? chipActive : "hover:bg-accent/60 text-muted-foreground")}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Difficulty filter">
          {difficulties.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDifficulty(d)}
              aria-pressed={difficulty === d}
              className={cn(chip, difficulty === d ? chipActive : "hover:bg-accent/60 text-muted-foreground")}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      {/* Results */}
      {error ? (
        <Card className="mt-7 border">
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            SkillCheck is temporarily unavailable. Please try again shortly.
          </CardContent>
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="mt-7 border border-dashed">
          <CardContent className="p-12 text-center">
            <SearchX className="mx-auto h-7 w-7 text-muted-foreground/50" />
            <p className="mt-3 text-sm font-medium">
              {tests.length === 0
                ? "No SkillChecks available yet."
                : "No SkillChecks match your filters."}
            </p>
            {tests.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => {
                  setQuery("");
                  setCategory("All");
                  setDifficulty("All");
                }}
              >
                Clear filters
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((t) => (
            <Card key={t.id} className="border transition-shadow hover:shadow-md">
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
                {t.description && (
                  <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {t.description}
                  </p>
                )}
                <div className="mt-3 flex items-center gap-4 text-xs text-muted-foreground">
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
    </div>
  );
}
