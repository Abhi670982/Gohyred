"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BadgeCheck, Lock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useUser } from "@clerk/nextjs";

interface VerifiedSkill {
  skill_name: string;
  skill_slug: string;
  best_percentage: number;
  verified: boolean;
}

export function VerifiedSkillsCard() {
  const { isSignedIn } = useUser();
  const [skills, setSkills] = useState<VerifiedSkill[] | null>(null);

  useEffect(() => {
    if (!isSignedIn) return;
    let cancelled = false;
    fetch("/api/skillcheck/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => !cancelled && setSkills(d?.verified_skills ?? []))
      .catch(() => !cancelled && setSkills([]));
    return () => {
      cancelled = true;
    };
  }, [isSignedIn]);

  if (!isSignedIn) return null;

  return (
    <Card className="border">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <BadgeCheck className="h-4 w-4 text-primary" /> Verified Skills
        </CardTitle>
      </CardHeader>
      <CardContent>
        {skills === null ? (
          <Skeleton className="h-14 w-full rounded-lg" />
        ) : skills.length === 0 ? (
          <p className="text-sm leading-relaxed text-muted-foreground">
            <Lock className="mr-1.5 inline h-3.5 w-3.5" />
            No verified skills yet.{" "}
            <Link href="/skillcheck/tests" className="text-primary hover:underline">
              Take a SkillCheck
            </Link>{" "}
            to prove a skill and display it here.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {skills.map((s) => (
              <li key={s.skill_slug} className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-medium">
                      {s.skill_name}
                      {s.verified && (
                        <BadgeCheck className="ml-1.5 inline h-3.5 w-3.5 text-primary" aria-label="Verified" />
                      )}
                    </p>
                    <span className="text-xs font-semibold tabular-nums text-primary">
                      {Math.round(s.best_percentage)}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-[width]"
                      style={{ width: `${Math.min(100, s.best_percentage)}%` }}
                    />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
