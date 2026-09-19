import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { prisma } from "@/lib/prisma";
import {
  ORCHESTRATOR_TRIGGER,
  ORCHESTRATOR_MANUAL_TRIGGER,
  ALL_PIPELINES,
  isCrawlerPipeline,
  type CrawlerPipeline,
} from "@/lib/crawler-orchestrator/run";
import {
  loadCrawlerProfiles,
  selectTodaysProfile,
  selectTomorrowsProfile,
  selectProfileForDay,
  getScheduleInfo,
  istDayKey,
} from "@/lib/crawler-orchestrator/profiles";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/crawler-orchestrator
 * Compact status payload for the Admin Crawler Monitoring dashboard:
 * current status, active run, last completed run, next scheduled run,
 * current/next daily profile, schedule, and per-pipeline outcomes.
 *
 * DB cost: bounded (a handful of indexed queries; no per-pipeline fan-out).
 */
export async function GET() {
  try {
    const adminUser = await verifyAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const [profiles, activeRun, lastRun, recentRuns] = await Promise.all([
      loadCrawlerProfiles(),
      prisma.crawlerRun.findFirst({
        where: {
          triggeredBy: { in: [ORCHESTRATOR_TRIGGER, ORCHESTRATOR_MANUAL_TRIGGER] },
          status: "RUNNING",
        },
        orderBy: { startedAt: "desc" },
        select: { id: true, startedAt: true, triggeredBy: true },
      }),
      prisma.crawlerRun.findFirst({
        where: {
          triggeredBy: { in: [ORCHESTRATOR_TRIGGER, ORCHESTRATOR_MANUAL_TRIGGER] },
          status: { not: "RUNNING" },
        },
        orderBy: { startedAt: "desc" },
      }),
      prisma.crawlerRun.findMany({
        where: { triggeredBy: { in: [ORCHESTRATOR_TRIGGER, ORCHESTRATOR_MANUAL_TRIGGER] } },
        orderBy: { startedAt: "desc" },
        take: 10,
        select: {
          id: true, startedAt: true, finishedAt: true, durationMs: true,
          status: true, triggeredBy: true, jobsFetched: true, newJobs: true,
          updatedJobs: true,
        },
      }),
    ]);

    const todays = await selectTodaysProfile().catch(() => null);
    const nextProfile = await selectTomorrowsProfile().catch(() => null);
    const schedule = getScheduleInfo();

    // Per-pipeline last outcomes come from persisted CrawlerSourceRun rows the
    // orchestrator writes per pipeline (source ∈ ALL_PIPELINES). ONE bounded
    // query feeds both the last run and the history rows (no N+1).
    const recentIds = recentRuns.map((r) => r.id);
    const pipelineRows = recentIds.length > 0
      ? await prisma.crawlerSourceRun.findMany({
          where: {
            crawlerRunId: { in: recentIds },
            source: { in: ALL_PIPELINES },
          },
          orderBy: { startedAt: "asc" },
          select: {
            crawlerRunId: true,
            source: true,
            status: true,
            startedAt: true,
            durationMs: true,
            validJobs: true,
            newJobs: true,
            updatedJobs: true,
            failedJobs: true,
            provider: true,
            errorMessage: true,
          },
        })
      : [];

    const byRun = new Map<string, Array<{
      pipeline: string;
      status: string;
      runAt: string;
      durationMs: number;
      jobsFound: number;
      jobsInserted: number;
      jobsUpdated: number;
      failures: number;
      profileId: string | null;
      error: string | null;
    }>>();
    const profileByRun = new Map<string, string | null>();
    for (const row of pipelineRows) {
      const list = byRun.get(row.crawlerRunId) ?? [];
      list.push({
        pipeline: row.source,
        status: row.status,
        runAt: row.startedAt.toISOString(),
        durationMs: row.durationMs,
        jobsFound: row.validJobs,
        jobsInserted: row.newJobs,
        jobsUpdated: row.updatedJobs,
        failures: row.failedJobs,
        profileId: row.provider ?? null,
        error: row.errorMessage,
      });
      byRun.set(row.crawlerRunId, list);
      if (row.provider && !profileByRun.has(row.crawlerRunId)) profileByRun.set(row.crawlerRunId, row.provider);
    }
    // Profile for a run = the one persisted on its pipeline rows; fall back to
    // deterministic date-of-run rotation derivation (older runs).
    const profileIdFor = (run: { id: string; startedAt: Date }): string | null =>
      profileByRun.get(run.id) ??
      selectProfileForDay(istDayKey(run.startedAt), profiles.profiles).id ??
      null;

    return NextResponse.json({
      success: true,
      data: {
        schedule: {
          label: schedule.label,
          cronUtc: schedule.cronUtc,
          nextRunUtc: schedule.nextRunUtc.toISOString(),
        },
        activeRun: activeRun,
        lastRun: lastRun
          ? {
              id: lastRun.id,
              startedAt: lastRun.startedAt,
              finishedAt: lastRun.finishedAt,
              durationMs: lastRun.durationMs,
              status: lastRun.status,
              triggeredBy: lastRun.triggeredBy,
              jobsFetched: lastRun.jobsFetched,
              newJobs: lastRun.newJobs,
              updatedJobs: lastRun.updatedJobs,
              profileId: profileIdFor(lastRun),
              pipelines: byRun.get(lastRun.id) ?? [],
            }
          : null,
        recentRuns: recentRuns.map((r) => ({
          ...r,
          profileId: profileIdFor(r),
          pipelines: byRun.get(r.id) ?? [],
        })),
        profiles: profiles.profiles.map((p) => ({
          id: p.id,
          name: p.name,
          keywords: p.keywords,
          location: p.location,
          enabled: p.enabled,
          isCurrent: todays?.profile.id === p.id,
          isNext: nextProfile?.id === p.id,
        })),
        currentProfile: todays
          ? { id: todays.profile.id, name: todays.profile.name, dayKey: todays.dayKey }
          : null,
        nextProfile: nextProfile ? { id: nextProfile.id, name: nextProfile.name } : null,
        pipelines: ALL_PIPELINES,
        todayDayKey: istDayKey(),
      },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load orchestrator status");
  }
}

/**
 * POST /api/admin/crawler-orchestrator
 * Admin manual run: one pipeline (or all) with custom keyword/location.
 * Uses the SAME orchestrator execution path, guard, and telemetry as the
 * scheduled run. Runs asynchronously (returns immediately with the run id).
 */
export async function POST(req: NextRequest) {
  try {
    const adminUser = await verifyAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    let body: {
      pipeline?: string;
      pipelines?: string[];
      keyword?: string;
      location?: string;
      sources?: string;
    } = {};
    try {
      body = await req.json();
    } catch {}

    const requested: string[] = body.pipeline
      ? [body.pipeline]
      : Array.isArray(body.pipelines)
        ? body.pipelines
        : [];
    const pipelines = requested.filter(isCrawlerPipeline) as CrawlerPipeline[];
    if (pipelines.length === 0) {
      return NextResponse.json(
        { success: false, error: "pipeline must be one of: " + ALL_PIPELINES.join(", ") },
        { status: 400 }
      );
    }

    // CRAWLER_ENABLED flag respected for manual runs too.
    const crawlerEnabled = (process.env.CRAWLER_ENABLED ?? "true").toLowerCase();
    if (crawlerEnabled === "false" || crawlerEnabled === "0") {
      return NextResponse.json(
        { success: false, error: "Crawler is disabled (CRAWLER_ENABLED=false)." },
        { status: 409 }
      );
    }

    const { acquireOrchestratorRun, executeOrchestratedRun, ORCHESTRATOR_MANUAL_TRIGGER } =
      await import("@/lib/crawler-orchestrator/run");
    const { istDayKey } = await import("@/lib/crawler-orchestrator/profiles");

    // Overlap guard: refuses when another orchestrator run is active.
    const guard = await acquireOrchestratorRun(ORCHESTRATOR_MANUAL_TRIGGER, istDayKey());
    if (!guard) {
      return NextResponse.json(
        {
          success: false,
          status: "ALREADY_RUNNING",
          message: "A crawler run is already in progress.",
        },
        { status: 409 }
      );
    }

    const sources = (body.sources || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const profile = {
      id: "manual-run",
      name: `Manual: ${pipelines.join("+")}`,
      keywords: body.keyword ? [body.keyword] : ["software engineer"],
      location: body.location || "India",
      ...(sources.length > 0 ? { playwrightSources: sources, jobspySites: sources } : {}),
    };

    // Execute in the background (after response) — bounded by the pipeline's
    // own internal limits; no additional concurrency introduced.
    const { after } = await import("next/server");
    after(async () => {
      try {
        const result = await executeOrchestratedRun({
          pipelines,
          profile,
          dayKey: istDayKey(),
          triggeredBy: ORCHESTRATOR_MANUAL_TRIGGER,
          crawlerRunId: guard.id,
        });
        console.log(
          `[Admin Manual Orchestrated Run] ${adminUser.email} → ${pipelines.join("+")}: ${result.overallStatus} (run ${guard.id})`
        );
      } catch (err: any) {
        console.error(`[Admin Manual Orchestrated Run] Failed (run ${guard.id}):`, err.message);
        await prisma.crawlerRun.update({
          where: { id: guard.id },
          data: { status: "FAILED", finishedAt: new Date(), errorCount: 1 },
        }).catch(() => {});
      }
    });

    return NextResponse.json({
      success: true,
      runId: guard.id,
      status: "RUNNING",
      message: `Manual ${pipelines.join("+")} run started.`,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to start manual crawl");
  }
}
