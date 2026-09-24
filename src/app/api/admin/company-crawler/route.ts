import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { prisma } from "@/lib/prisma";
import { enqueueCrawlJob } from "@/lib/queue";
import { companies } from "@/lib/jobs/companySearchUrls";
import { classifyCompanyError } from "@/lib/company-crawler/errors";
import {
  COMPANY_CAREER_TRIGGER_ADMIN,
  COMPANY_CAREER_TRIGGERS,
  COMPANY_CAREER_DEFAULT_KEYWORD,
} from "@/lib/company-crawler/constants";
import {
  reclaimStaleCompanyCrawlerRuns,
  countEnabledCompanies,
} from "@/lib/company-crawler/service";
import { getCompanyCrawlerLockOwner } from "@/lib/company-crawler/lock";
import {
  getCompanyCrawlerLiveStatus,
  type CompanyCrawlerLiveStatus,
} from "@/lib/company-crawler/live-status";

export const dynamic = "force-dynamic";

// ─── Cheap polling path (Issue A) ─────────────────────────────────────────
// The dashboard polls this endpoint every 5s while a crawl runs. Two caches
// bound the cost so polling never hammers Postgres:
//   1. liveStatusCache  — 3s in-process cache over ONE Redis GET.
//   2. dbSnapshotCache   — 15s in-process cache over the heavy DB report
//      (latest run + 10-row history + ~90 company rows + lock owner).
// The crawler itself writes a tiny Redis "live status" blob; while RUNNING the
// run summary is served from that blob and the DB snapshot only refreshes
// every 15s. On completion the durable DB report is authoritative.
const LIVE_STATUS_CACHE_TTL_MS = 3_000;
const DB_SNAPSHOT_TTL_MS = 15_000;

interface DbSnapshot {
  run: any;
  history: any[];
  dbCompanies: any[];
  lockOwner: string | null;
}

let liveStatusCache: { at: number; value: CompanyCrawlerLiveStatus | null } | null = null;
let dbSnapshotCache: { at: number; value: DbSnapshot } | null = null;

async function readLiveStatusCached(): Promise<CompanyCrawlerLiveStatus | null> {
  const now = Date.now();
  if (liveStatusCache && now - liveStatusCache.at < LIVE_STATUS_CACHE_TTL_MS) {
    return liveStatusCache.value;
  }
  const value = await getCompanyCrawlerLiveStatus().catch(() => null);
  liveStatusCache = { at: now, value };
  return value;
}

async function readDbSnapshotCached(): Promise<DbSnapshot> {
  const now = Date.now();
  if (dbSnapshotCache && now - dbSnapshotCache.at < DB_SNAPSHOT_TTL_MS) {
    return dbSnapshotCache.value;
  }
  // Reclaim is a write, so it is intentionally coupled to the 15s refresh
  // (at most one reclaim attempt per 15s per process).
  await reclaimStaleCompanyCrawlerRuns().catch(() => {});

  const [run, history, dbCompanies, lockOwner] = await Promise.all([
    prisma.crawlerRun.findFirst({
      where: {
        triggeredBy: { in: COMPANY_CAREER_TRIGGERS },
        status: { not: "SKIPPED" },
      },
      orderBy: { startedAt: "desc" },
    }),
    prisma.crawlerRun.findMany({
      where: { triggeredBy: { in: COMPANY_CAREER_TRIGGERS } },
      orderBy: { startedAt: "desc" },
      take: 10,
      select: {
        id: true,
        startedAt: true,
        finishedAt: true,
        durationMs: true,
        status: true,
        triggeredBy: true,
        totalSources: true,
        successfulSources: true,
        failedSources: true,
        jobsFetched: true,
        newJobs: true,
        updatedJobs: true,
        duplicateJobs: true,
        rejectedJobs: true,
        skippedKnownJobs: true,
        errorCount: true,
      },
    }),
    prisma.company.findMany({
      where: { name: { in: companies.map((c) => c.company) } },
      select: {
        name: true,
        crawlStatus: true,
        lastSync: true,
        jobsFound: true,
        lastError: true,
        isEnabled: true,
      },
    }),
    getCompanyCrawlerLockOwner(),
  ]);

  const value: DbSnapshot = { run, history, dbCompanies, lockOwner };
  dbSnapshotCache = { at: now, value };
  return value;
}

/**
 * POST /api/admin/company-crawler
 * Admin-triggered Company Sites (careers) crawl.
 *
 * Returns immediately after creating the CrawlerRun and enqueuing into
 * BullMQ (the same worker + crawl service used by the 8-hour cron). The
 * worker executes runCompanyCareersCrawler, which honors the distributed
 * lock — so an admin run never competes with the scheduled run.
 */
export async function POST() {
  try {
    const adminUser = await verifyAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    // Reclaim stale RUNNING careers runs from a crashed worker (lock-based).
    await reclaimStaleCompanyCrawlerRuns().catch(() => {});

    // A careers crawl is already running when the distributed lock is held OR
    // a recent careers run is still RUNNING in the DB. Reject with 409 so the
    // admin button shows the real state instead of stacking duplicates.
    const lockOwner = await getCompanyCrawlerLockOwner();
    const activeRun = await prisma.crawlerRun.findFirst({
      where: { status: "RUNNING", triggeredBy: { in: COMPANY_CAREER_TRIGGERS } },
      orderBy: { startedAt: "desc" },
      select: { id: true, startedAt: true, triggeredBy: true },
    });

    if (lockOwner || activeRun) {
      return NextResponse.json(
        {
          success: false,
          status: "ALREADY_RUNNING",
          message: "A Company Sites Crawler run is already in progress.",
          runId: activeRun?.id || lockOwner || null,
          data: {
            crawlerRunId: activeRun?.id || lockOwner,
            startedAt: activeRun?.startedAt ?? null,
            triggeredBy: activeRun?.triggeredBy ?? "LOCK",
          },
        },
        { status: 409 }
      );
    }

    const crawlerRun = await prisma.crawlerRun.create({
      data: {
        status: "RUNNING",
        triggeredBy: COMPANY_CAREER_TRIGGER_ADMIN,
        startedAt: new Date(),
        totalSources: countEnabledCompanies(),
      },
    });

    console.log(`[Admin Company Crawler] Admin ${adminUser.email} triggered careers crawl (runId: ${crawlerRun.id})...`);

    const res = await enqueueCrawlJob({
      category: "COMPANY_CAREER" as any,
      provider: "CAREERS",
      keyword: COMPANY_CAREER_DEFAULT_KEYWORD,
      location: "India",
      crawlerRunId: crawlerRun.id,
      triggeredBy: COMPANY_CAREER_TRIGGER_ADMIN,
      jobIdOverride: `company-crawler-admin-${crawlerRun.id}`,
    });

    if (!res.enqueued) {
      // Infra failure (e.g. no Redis in production). The worker will never
      // execute this run, so fail fast instead of leaving a zombie RUNNING row.
      await prisma.crawlerRun.update({
        where: { id: crawlerRun.id },
        data: { status: "SKIPPED", finishedAt: new Date(), durationMs: 0 },
      });
      return NextResponse.json(
        {
          success: false,
          error: "Background crawl execution is unavailable right now (crawl worker / Redis not reachable).",
          runId: crawlerRun.id,
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      runId: crawlerRun.id,
      status: "RUNNING",
      message: "Company Sites Crawler started successfully.",
      data: {
        crawlerRunId: crawlerRun.id,
        status: "RUNNING",
        startedAt: crawlerRun.startedAt,
        triggeredBy: COMPANY_CAREER_TRIGGER_ADMIN,
      },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to trigger company sites crawl");
  }
}

/**
 * GET /api/admin/company-crawler
 * Status + per-company crawl report for the Company Sites Crawler.
 *
 * Run-level state comes from CrawlerRun (reused model); per-company compact
 * telemetry (status, job count, error + category) comes from the existing
 * `companies` table, merged with the static 90-company registry.
 */
export async function GET() {
  try {
    const adminUser = await verifyAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const snapshot = await readDbSnapshotCached();
    const live = await readLiveStatusCached();
    const liveRunning = live?.status === "RUNNING";

    // While RUNNING, the run-level summary is served from the compact Redis
    // live blob (ONE cheap GET). Terminal/missing → the durable DB run row is
    // the source of truth for the final report.
    const run =
      liveRunning && live
        ? {
            id: live.runId,
            status: "RUNNING" as const,
            triggeredBy: live.triggeredBy,
            startedAt: live.startedAt,
            finishedAt: null,
            durationMs: Math.max(0, Date.now() - new Date(live.startedAt).getTime()),
            totalSources: live.totalCompanies,
            successfulSources: Math.max(0, live.processedCompanies - live.failedCompanies),
            failedSources: live.failedCompanies,
            jobsFetched: live.jobsFetched,
            newJobs: live.newJobs,
            updatedJobs: live.updatedJobs,
            duplicateJobs: 0,
            rejectedJobs: 0,
            skippedKnownJobs: 0,
            errorCount: live.failedCompanies,
            mode: live.mode ?? null,
            boards: live.boardsAttempted != null
              ? {
                  attempted: live.boardsAttempted,
                  success: live.boardsSuccess ?? 0,
                  empty: live.boardsEmpty ?? 0,
                  partial: live.boardsPartial ?? 0,
                  failed: live.boardsFailed ?? 0,
                  unsupported: live.boardsUnsupported ?? 0,
                  skippedFresh: live.boardsSkippedFresh ?? 0,
                  discovered: live.boardsDiscovered ?? 0,
                  discoveredCompanies: live.discoveredCompanies ?? 0,
                }
              : null,
          }
        : snapshot.run;

    const isRunning =
      liveRunning || Boolean(snapshot.lockOwner) || snapshot.run?.status === "RUNNING";

    const runStartedAt = run?.startedAt ?? null;
    const runStartedAtMs = runStartedAt ? new Date(runStartedAt).getTime() : null;
    const liveOutcomes = live?.companyOutcomes ?? null;

    const dbMap = new Map<string, (typeof snapshot.dbCompanies)[number]>();
    for (const db of snapshot.dbCompanies) dbMap.set(db.name, db);

    const providerOrder: Record<string, number> = {
      greenhouse: 1,
      ashby: 2,
      lever: 3,
      smartrecruiters: 4,
      recruitee: 5,
      workable: 6,
      breezy: 7,
      unknown: 8,
    };
    const priorityOrder: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

    const reportCompanies = companies
      .map((c) => {
        const dbRow = dbMap.get(c.company);
        const runInfo = liveOutcomes?.[c.company];
        return {
          company: c.company,
          atsType: c.atsType,
          priority: c.priority,
          enabled: c.enabled !== false,
          careerUrl: c.careersUrl,
          // ── CURRENT company state (durable `companies` table) ──────────
          scope: "current" as const,
          crawlStatus: dbRow?.crawlStatus ?? "never_run",
          lastSync: dbRow?.lastSync ?? null,
          jobsFound: dbRow?.jobsFound ?? 0,
          lastError: dbRow?.lastError ?? null,
          errorCategory: dbRow?.lastError ? classifyCompanyError(new Error(dbRow.lastError)) : null,
          // "Touched by the run currently displayed" := lastSync advanced at/after
          // that run's start. Sound because lastSync is monotonic and failures
          // never advance it.
          syncedThisRun:
            runStartedAtMs != null &&
            !!dbRow?.lastSync &&
            new Date(dbRow.lastSync).getTime() >= runStartedAtMs,
          // ── THIS-RUN state (live blob only; NOT persisted per run) ─────
          runOutcome: runInfo?.outcome ?? null,
          reconciledThisRun: runInfo?.reconciled ?? null,
          closedThisRun: runInfo?.closedJobs ?? 0,
        };
      })
      .sort((a, b) => {
        const p = priorityOrder[a.priority] - priorityOrder[b.priority];
        if (p !== 0) return p;
        const at = (providerOrder[a.atsType] ?? 99) - (providerOrder[b.atsType] ?? 99);
        if (at !== 0) return at;
        return a.company.localeCompare(b.company);
      });

    const statusCounts: Record<string, number> = { never_run: 0, idle: 0, success: 0, failed: 0, crawling: 0 };
    for (const c of reportCompanies) {
      statusCounts[c.crawlStatus] = (statusCounts[c.crawlStatus] ?? 0) + 1;
    }

    const syncedThisRun = reportCompanies.filter((c) => c.syncedThisRun).length;
    const reconciledThisRun = reportCompanies.filter((c) => c.reconciledThisRun === true).length;
    const skippedReconciliationThisRun = reportCompanies.filter(
      (c) => c.runOutcome != null && c.runOutcome !== "not_attempted" && c.reconciledThisRun !== true
    ).length;

    return NextResponse.json({
      success: true,
      data: {
        isRunning,
        lockOwner: snapshot.lockOwner,
        // Compact live blob passthrough (null when no run is live/cached).
        live: live
          ? {
              runId: live.runId,
              status: live.status,
              triggeredBy: live.triggeredBy,
              startedAt: live.startedAt,
              updatedAt: live.updatedAt,
              mode: live.mode ?? null,
              totalCompanies: live.totalCompanies,
              processedCompanies: live.processedCompanies,
              failedCompanies: live.failedCompanies,
              jobsFetched: live.jobsFetched,
              newJobs: live.newJobs,
              updatedJobs: live.updatedJobs,
            }
          : null,
        run,
        history: snapshot.history,
        companies: reportCompanies,
        summary: {
          // Authoritative crawl mode of the last displayed run.
          mode: run?.mode ?? (live?.mode ?? null),
          registryTotal: companies.length,
          enabled: reportCompanies.filter((c) => c.enabled).length,
          ...statusCounts,
          syncedThisRun,
          reconciledThisRun,
          skippedReconciliationThisRun,
          lastRunAt: run?.startedAt ?? null,
          // Board-mode authoritative scope (V2). Present when the run was a
          // DISCOVERY_BOARD_MODE run; the 90-company registry above is then a
          // legacy reference list, NOT the crawl scope.
          board: run?.mode === "DISCOVERY_BOARD_MODE"
            ? {
                attempted: run.totalSources,
                successful: run.successfulSources,
                failed: run.failedSources,
                jobsFetched: run.jobsFetched,
                newJobs: run.newJobs,
                updatedJobs: run.updatedJobs,
              }
            : null,
        },
        // Explicitly labels the two scopes so the UI never conflates the
        // durable per-company state with this-run results.
        reporting: {
          currentState: "companies table (lastSync / jobsFound / crawlStatus / lastError)",
          runHistory: "CrawlerRun aggregates (run-level only)",
          perRunCompanyResultsPersisted: false,
          note:
            "Per-company fields labelled `scope: current` are the CURRENT stored state. " +
            "In DISCOVERY_BOARD_MODE (V2) the authoritative run scope is summary.board " +
            "(boards attempted/successful/failed + jobs); the merged 90-company registry " +
            "below is a legacy reference list, not the crawl universe. `runOutcome` / " +
            "`reconciledThisRun` / `closedThisRun` describe the live or most recent run " +
            "only; historical per-run per-company results are not persisted.",
        },
      },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to fetch company crawler report");
  }
}

// Keep NextRequest import used even though handlers take no args, for symmetry
// with other admin route handlers and future query params.
export type CompanyCrawlerRouteRequest = NextRequest;