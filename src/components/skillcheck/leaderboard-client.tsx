"use client";

import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/skillcheck/domain";
import { Trophy } from "lucide-react";
import { useUser } from "@clerk/nextjs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { LeaderboardEntryDTO, LeaderboardScope } from "@/lib/skillcheck/types";
import { cn } from "@/lib/utils";

const scopes: { value: LeaderboardScope; label: string }[] = [
  { value: "all", label: "All Time" },
  { value: "weekly", label: "This Week" },
  { value: "monthly", label: "This Month" },
];

export function LeaderboardClient({
  tests,
}: {
  tests: { slug: string; title: string }[];
}) {
  const { user } = useUser();
  const [scope, setScope] = useState<LeaderboardScope>("all");
  const [testSlug, setTestSlug] = useState("all");
  const [entries, setEntries] = useState<LeaderboardEntryDTO[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ scope });
    if (testSlug !== "all") params.set("test", testSlug);
    fetch(`/api/skillcheck/leaderboard?${params}`)
      .then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((d) => !cancelled && setEntries(d.entries ?? []))
      .catch(() => !cancelled && setEntries([]))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [scope, testSlug]);

  const medal = (rank: number) =>
    rank === 1
      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
      : rank === 2
        ? "bg-slate-500/10 text-slate-500"
        : rank === 3
          ? "bg-orange-500/10 text-orange-600 dark:text-orange-400"
          : "";

  return (
    <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 py-7">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Leaderboard</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Best valid score per candidate. Ties break by faster completion.
          </p>
        </div>
        <Select value={testSlug} onValueChange={setTestSlug}>
          <SelectTrigger className="h-9 w-[210px]" aria-label="Filter by test">
            <SelectValue placeholder="All tests" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All tests</SelectItem>
            {tests.map((t) => (
              <SelectItem key={t.slug} value={t.slug}>
                {t.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </header>

      <div className="mt-4 flex gap-1.5" role="tablist" aria-label="Time scope">
        {scopes.map((s) => (
          <button
            key={s.value}
            role="tab"
            aria-selected={scope === s.value}
            onClick={() => setScope(s.value)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm min-h-[34px] transition-colors",
              scope === s.value
                ? "border-primary/40 bg-primary/10 font-medium text-primary"
                : "text-muted-foreground hover:bg-accent/60"
            )}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {loading ? (
          <div className="space-y-1.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full rounded-xl" />
            ))}
          </div>
        ) : !entries?.length ? (
          <div className="rounded-2xl border border-dashed bg-card p-12 text-center">
            <Trophy className="mx-auto h-7 w-7 text-muted-foreground/50" />
            <p className="mt-3 text-sm font-medium">
              Leaderboard results will appear once candidates complete this SkillCheck.
            </p>
          </div>
        ) : (
          <ol className="space-y-1.5">
            {entries.map((e) => {
              // Attempts store the Clerk userId — exact match.
              const isMe = user?.id != null && e.user_id === user.id;
              return (
                <li
                  key={`${e.rank}-${e.display_name}`}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border bg-card p-3 sm:gap-3.5 sm:px-4",
                    isMe && "border-primary/40 bg-primary/[0.04] ring-1 ring-primary/20"
                  )}
                >
                  <span
                    className={cn(
                      "flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-xs font-semibold tabular-nums",
                      medal(e.rank) || "bg-muted text-muted-foreground"
                    )}
                  >
                    {e.rank}
                  </span>
                  <Avatar className="h-8 w-8">
                    <AvatarImage src={e.avatar_url ?? undefined} alt="" />
                    <AvatarFallback className="text-[11px] font-semibold">
                      {e.display_name.slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {e.display_name}
                      {isMe && (
                        <span className="ml-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                          You
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{e.test_title}</p>
                  </div>
                  <p className="hidden text-xs text-muted-foreground tabular-nums sm:block">
                    {new Date(e.completed_at).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                    })}
                  </p>
                  <div className="w-16 text-right">
                    <p className="text-sm font-semibold tabular-nums">
                      {Math.round(e.percentage)}%
                    </p>
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      {formatDuration(e.time_taken_seconds)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
