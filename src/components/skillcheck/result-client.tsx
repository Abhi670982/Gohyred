"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  RotateCcw,
  Share2,
  Target,
  TrendingUp,
  Trophy,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ResultDTO } from "@/lib/skillcheck/types";
import { formatDuration } from "@/lib/skillcheck/domain";
import { formatRemainingSeconds } from "@/lib/skillcheck/policy-format";
import { cn } from "@/lib/utils";

export function ResultClient({
  result: initial,
  error,
  attemptId,
}: {
  result: ResultDTO | null;
  error: string | null;
  attemptId: string;
}) {
  const [result, setResult] = useState<ResultDTO | null>(initial);
  const [refreshing, setRefreshing] = useState(false);

  // Live cooldown countdown from the server-provided policy (never hardcoded).
  const [cooldownRemaining, setCooldownRemaining] = useState<number>(
    initial?.policy?.cooldown_active ? initial.policy.cooldown_remaining_seconds : 0
  );
  const cooldownTicking = cooldownRemaining > 0;
  useEffect(() => {
    if (!cooldownTicking) return;
    const t = setInterval(() => {
      setCooldownRemaining((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownTicking]);

  // While the background pipeline finalizes the certificate, poll a few times.
  useEffect(() => {
    if (!result || result.certificate || !result.passed) return;
    let cancelled = false;
    let tries = 0;
    const t = setInterval(async () => {
      tries += 1;
      if (tries > 6) {
        clearInterval(t);
        return;
      }
      setRefreshing(true);
      try {
        const res = await fetch(`/api/skillcheck/results/${attemptId}`, { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && data?.certificate) setResult(data);
          if (!cancelled && data?.certificate) clearInterval(t);
        }
      } catch {
        /* ignore */
      } finally {
        if (!cancelled) setRefreshing(false);
      }
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [result, attemptId]);

  if (error || !result) {
    return (
      <div className="mx-auto w-full max-w-lg px-4 py-20 text-center">
        <AlertTriangle className="mx-auto h-8 w-8 text-amber-500" />
        <p className="mt-3 text-sm font-medium">{error ?? "Result unavailable."}</p>
        <Button className="mt-6" asChild>
          <Link href="/skillcheck/tests">Back to SkillChecks</Link>
        </Button>
      </div>
    );
  }

  const passed = result.passed;

  async function share() {
    const siteUrl =
      process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? window.location.origin;
    const url = result?.certificate
      ? `${siteUrl}/verify/${result.certificate.verification_token}`
      : `${siteUrl}/skillcheck`;
    const text = passed
      ? `I scored ${Math.round(result!.percentage)}% on the ${result!.test_title} SkillCheck on Gohyred.`
      : `I attempted the ${result!.test_title} SkillCheck on Gohyred.`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Gohyred SkillCheck", text, url });
        return;
      } catch {
        /* fall through to clipboard */
      }
    }
    await navigator.clipboard.writeText(`${text} ${url}`).catch(() => {});
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 py-7">
      {/* Verdict header — compact, score-forward */}
      <Card className={cn("border", passed ? "border-emerald-500/40" : "border-amber-500/40")}>
        <CardContent className="p-5 sm:p-6 text-center">
          <span
            className={cn(
              "mx-auto flex h-11 w-11 items-center justify-center rounded-full",
              passed ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
            )}
          >
            {passed ? <CheckCircle2 className="h-5.5 w-5.5" /> : <XCircle className="h-5.5 w-5.5" />}
          </span>
          <p className="mt-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {result.test_title}
          </p>
          <p className="mt-0.5 text-[2rem] leading-none font-semibold tabular-nums tracking-tight">
            {Math.round(result.percentage)}%
          </p>
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
            <Badge
              variant="outline"
              className={cn(
                "border-transparent text-xs",
                passed ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
              )}
            >
              {passed ? "Passed" : "Not Passed"}
            </Badge>
            <Badge variant="secondary" className="text-xs">{result.level}</Badge>
          </div>
          <p className="mt-2.5 text-xs text-muted-foreground">
            {result.score} of {result.total} correct · {formatDuration(result.time_taken_seconds)}
          </p>
        </CardContent>
      </Card>

      <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
        {[
          { icon: CheckCircle2, label: "Correct", value: String(result.correct_count), tone: "text-emerald-600 dark:text-emerald-400" },
          { icon: XCircle, label: "Incorrect", value: String(result.incorrect_count), tone: "text-destructive" },
          { icon: Target, label: "Accuracy", value: `${result.accuracy}%`, tone: "text-primary" },
        ].map(({ icon: Icon, label, value, tone }) => (
          <Card key={label} className="border">
            <CardContent className="flex items-center gap-2.5 p-3.5">
              <Icon className={cn("h-4.5 w-4.5", tone)} />
              <div>
                <p className="text-[11px] text-muted-foreground">{label}</p>
                <p className="text-sm font-semibold tabular-nums">{value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mt-4 grid gap-2.5 md:grid-cols-2">
        <Card className="border">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <TrendingUp className="h-4 w-4 text-emerald-500" /> Strengths
            </CardTitle>
          </CardHeader>
          <CardContent>
            {result.strengths.length ? (
              <div className="flex flex-wrap gap-2">
                {result.strengths.map((s) => (
                  <Badge key={s} variant="secondary" className="font-normal">{s}</Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Not enough topic data yet — keep taking SkillChecks to see strengths here.
              </p>
            )}
          </CardContent>
        </Card>
        <Card className="border">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Target className="h-4 w-4 text-amber-500" /> Areas for Improvement
            </CardTitle>
          </CardHeader>
          <CardContent>
            {result.improvements.length ? (
              <div className="flex flex-wrap gap-2">
                {result.improvements.map((s) => (
                  <Badge key={s} variant="secondary" className="font-normal">{s}</Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                No weak topics identified in this attempt.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Certificate */}
      {passed && (
        <Card className="mt-4 border">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Award className="h-4 w-4 text-primary" /> Certificate
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {result.certificate ? (
              <>
                <p className="text-sm text-muted-foreground">
                  Certificate <span className="font-medium text-foreground">{result.certificate.number}</span>{" "}
                  has been issued. A download link and verification URL were emailed to you.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button asChild>
                    <a href={`/api/skillcheck/certificates/${result.certificate.id}/download`}>
                      <Download className="mr-2 h-4 w-4" /> Download Certificate
                    </a>
                  </Button>
                  <Button variant="outline" asChild>
                    <Link href={`/skillcheck/certificates/${result.certificate.id}`}>
                      <FileText className="mr-2 h-4 w-4" /> View Certificate
                    </Link>
                  </Button>
                  <Button variant="outline" onClick={share}>
                    <Share2 className="mr-2 h-4 w-4" /> Share Achievement
                  </Button>
                </div>
                {refreshing && (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Finalizing your PDF…
                  </p>
                )}
              </>
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Your certificate is being generated. It will appear in{" "}
                <Link href="/skillcheck/certificates" className="text-primary hover:underline">
                  your certificates
                </Link>{" "}
                shortly.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Actions — retake state is the server policy, not a guess */}
      <div className="mt-4 flex flex-wrap gap-2 items-center">
        {result.policy && !result.policy.retake_allowed ? (
          <Button variant="outline" disabled title="Retake unavailable">
            <RotateCcw className="mr-2 h-4 w-4" />
            {result.policy.attempts_used >= result.policy.attempts_allowed
              ? `All ${result.policy.attempts_allowed} attempts used`
              : cooldownRemaining > 0
                ? `Retake in ${formatRemainingSeconds(cooldownRemaining)}`
                : "Retake unavailable"}
          </Button>
        ) : (
          <Button variant="outline" asChild>
            <Link href={`/skillcheck/tests/${result.test_slug}`}>
              <RotateCcw className="mr-2 h-4 w-4" /> Retake
            </Link>
          </Button>
        )}
        {result.next_test && (
          <Button variant="outline" asChild>
            <Link href={`/skillcheck/tests/${result.next_test.slug}`}>
              Next SkillCheck: {result.next_test.title}
              <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
        )}
        <Button variant="outline" asChild>
          <Link href="/skillcheck/leaderboard">
            <Trophy className="mr-2 h-4 w-4" /> View Leaderboard
          </Link>
        </Button>
        <Button variant="outline" asChild>
          <Link href="/skillcheck/certificates">
            <Award className="mr-2 h-4 w-4" /> My Certificates
          </Link>
        </Button>
      </div>
    </div>
  );
}
