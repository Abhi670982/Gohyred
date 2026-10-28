/**
 * Unified Crawler Orchestrator — Daily Crawl Executor
 *
 * The ONE scheduled crawl (08:00 IST daily, GitHub Actions) plus admin manual
 * runs all land here. Coordinates the EXISTING pipelines without rewriting
 * them:
 *   1. Company Careers → runCompanyCareersCrawler() (existing service)
 *   2. Job Portals     → crawlPortalJobs()          (existing crawler)
 *   3. JobSpy          → run-jobspy-bulk.ts         (existing Python venv runner)
 *   4. Playwright      → crawlPlaywrightJobs() + persistPlaywrightJobs()
 *
 * Guarantees:
 *  - Per-pipeline error isolation: one failing pipeline never fails the others
 *    and the overall run honestly reports partial failure.
 *  - Overlap protection reuses the EXISTING crawler_run RUNNING-row guard (the
 *    same mechanism the manual admin trigger and the portal crawler use) plus
 *    the existing company-crawler distributed lock for the careers pipeline.
 *  - Manual runs can target a single pipeline with custom keyword/location.
 *  - Run-level finalization: the orchestrator performs the cross-cutting side
 *    effects EXACTLY ONCE for the whole run (single expiry sweep, changed-jobs
 *    Startup Radar enrichment, activeJobCount refresh when closures/expiry
 *    changed counts, and ONE jobs-cache version bump). Individual pipelines
 *    report mutations into a CrawlerRunFinalizer instead of each bumping the
 *    cache / enriching per source.
 */

import { prisma } from "../prisma";
import { createCrawlerRunFinalizer, type CrawlerRunFinalizer } from "./run-finalizer";

// ─── Pipeline identity ───────────────────────────────────────────────────────

export type CrawlerPipeline =
  | "company-careers"
  | "job-portals"
  | "jobspy"
  | "playwright";

export const ALL_PIPELINES: CrawlerPipeline[] = [
  "company-careers",
  "job-portals",
  "jobspy",
  "playwright",
];

export function isCrawlerPipeline(v: unknown): v is CrawlerPipeline {
  return typeof v === "string" && (ALL_PIPELINES as string[]).includes(v);
}

/** Trigger markers recorded on CrawlerRun rows (extend, don't collide). */
export const ORCHESTRATOR_TRIGGER = "ORCHESTRATOR_SCHEDULED";
export const ORCHESTRATOR_MANUAL_TRIGGER = "ORCHESTRATOR_MANUAL";

// ─── Run options ─────────────────────────────────────────────────────────────

export interface OrchestratedRunOptions {
  /** Pipelines to execute. Default: all four (scheduled daily crawl). */
  pipelines?: CrawlerPipeline[];
  /** Selected daily profile (keywords + location). */
  profile: {
    id: string;
    name: string;
    keywords: string[];
    location: string;
    playwrightSources?: string[];
    portals?: string[];
    jobspySites?: string[];
  };
  /** IST day key this run belongs to (rotation determinism + idempotency). */
  dayKey: string;
  triggeredBy: string;
  /** Pre-created CrawlerRun id (overlap guard already acquired by caller). */
  crawlerRunId: string;
  /** Crawl page depth passthrough — never raised beyond existing defaults. */
  maxPages?: number;
}

export interface PipelineOutcome {
  pipeline: CrawlerPipeline;
  status: "success" | "empty" | "partial" | "failed" | "skipped_lock" | "dispatch_failed";
  durationMs: number;
  jobsFound: number;
  jobsInserted: number;
  jobsUpdated: number;
  failures: number;
  error?: string;
}

export interface OrchestratedRunResult {
  crawlerRunId: string;
  dayKey: string;
  profileId: string;
  triggeredBy: string;
  pipelines: PipelineOutcome[];
  overallStatus: "SUCCESS" | "PARTIAL_SUCCESS" | "FAILED";
  durationMs: number;
  totalJobsFound: number;
  totalInserted: number;
  totalUpdated: number;
}

// ─── Overlap guard (reuses existing crawler_run RUNNING-row convention) ──────

const OVERLAP_WINDOW_MS = 6 * 60 * 60 * 1000; // 6h safety window

/**
 * Acquire the orchestrator overlap guard by creating a RUNNING CrawlerRun row,
 * unless a recent orchestrator run is still RUNNING. Returns null when a run
 * is already in progress (manual/scheduled/retry overlap → skip, not queue).
 */
export async function acquireOrchestratorRun(
  triggeredBy: string,
  dayKey: string
): Promise<{ id: string } | null> {
  const staleCutoff = new Date(Date.now() - OVERLAP_WINDOW_MS);

  // Reclaim abandoned RUNNING rows older than the safety window first.
  await prisma.crawlerRun.updateMany({
    where: {
      triggeredBy: { in: [ORCHESTRATOR_TRIGGER, ORCHESTRATOR_MANUAL_TRIGGER] },
      status: "RUNNING",
      startedAt: { lt: staleCutoff },
    },
    data: { status: "FAILED", finishedAt: new Date(), errorCount: 1 },
  }).catch(() => {});

  const active = await prisma.crawlerRun.findFirst({
    where: {
      triggeredBy: { in: [ORCHESTRATOR_TRIGGER, ORCHESTRATOR_MANUAL_TRIGGER] },
      status: "RUNNING",
    },
    select: { id: true },
  });
  if (active) return null;

  const run = await prisma.crawlerRun.create({
    data: {
      status: "RUNNING",
      triggeredBy,
      startedAt: new Date(),
      totalSources: ALL_PIPELINES.length,
    },
  });
  // dayKey is carried on the run for retry-idempotency diagnostics.
  console.log(`[Orchestrator] Acquired run ${run.id} for day ${dayKey}`);
  return { id: run.id };
}

function pipelineStatusToSourceRunStatus(status: PipelineOutcome["status"]): string {
  switch (status) {
    case "success":
    case "empty":
      return "SUCCESS";
    case "partial":
      return "PARTIAL_SUCCESS";
    case "skipped_lock":
      return "SKIPPED";
    case "failed":
    case "dispatch_failed":
      return "FAILED";
  }
}

/** Finalize the orchestrator CrawlerRun row with aggregated outcome. */
export async function finalizeOrchestratorRun(
  runId: string,
  result: Omit<OrchestratedRunResult, "crawlerRunId">
): Promise<void> {
  // Run start instant (finalize does not receive startedAt, so derive it).
  const runStart = new Date(Date.now() - result.durationMs);
  await prisma.crawlerRun.update({
    where: { id: runId },
    data: {
      status: result.overallStatus,
      finishedAt: new Date(),
      durationMs: Math.round(result.durationMs),
      jobsFetched: result.totalJobsFound,
      newJobs: result.totalInserted,
      updatedJobs: result.totalUpdated,
      errorCount: result.pipelines.filter(
        (p) => p.status === "failed" || p.status === "dispatch_failed"
      ).length,
      successfulSources: result.pipelines.filter(
        (p) => p.status === "success" || p.status === "empty"
      ).length,
      failedSources: result.pipelines.filter(
        (p) => p.status === "failed" || p.status === "dispatch_failed"
      ).length,
    },
  }).catch((err) => {
    console.warn(`[Orchestrator] Failed to finalize run ${runId}:`, err.message);
  });

  // Persist per-pipeline outcomes as CrawlerSourceRun rows (existing table, no
  // migration) so the monitoring dashboard can render honest per-pipeline
  // cards and history. `source` = pipeline name; `provider` carries the daily
  // profile id. Failure here must never break finalize.
  await prisma.crawlerSourceRun.createMany({
    data: result.pipelines.map((p) => ({
      crawlerRunId: runId,
      source: p.pipeline,
      status: pipelineStatusToSourceRunStatus(p.status),
      startedAt: runStart,
      finishedAt: new Date(),
      durationMs: Math.round(p.durationMs),
      pagesAttempted: 1,
      pagesSucceeded: p.status === "failed" ? 0 : 1,
      rawJobs: p.jobsFound,
      validJobs: p.jobsFound,
      newJobs: p.jobsInserted,
      updatedJobs: p.jobsUpdated,
      failedJobs: p.failures,
      provider: result.profileId,
      errorMessage: p.error ? p.error.slice(0, 500) : null,
    })),
  }).catch((err) => {
    console.warn(`[Orchestrator] Failed to persist pipeline outcomes for run ${runId}:`, err.message);
  });
}

// ─── Per-pipeline executors (thin wrappers over EXISTING implementations) ────

async function runCompanyCareers(
  options: OrchestratedRunOptions,
  outcome: PipelineOutcome,
  finalizer: CrawlerRunFinalizer
): Promise<PipelineOutcome> {
  const started = Date.now();
  try {
    const { runCompanyCareersCrawler } = await import("../company-crawler/service");
    const res = await runCompanyCareersCrawler({
      keyword: options.profile.keywords[0] || "software engineer",
      triggeredBy: options.triggeredBy,
      crawlerRunId: options.crawlerRunId,
      finalizer,
    });
    return {
      ...outcome,
      durationMs: Date.now() - started,
      jobsFound: res.jobsFetched || 0,
      jobsInserted: res.newJobs || 0,
      jobsUpdated: res.updatedJobs || 0,
      failures: res.companyFailed || 0,
      status:
        res.status === "SKIPPED"
          ? "skipped_lock"
          : (res.jobsFetched || 0) === 0
            ? "empty"
            : (res.companyFailed || 0) > 0 && (res.companySuccess || 0) > 0
              ? "partial"
              : (res.companyFailed || 0) > 0
                ? "failed"
                : "success",
    };
  } catch (err: any) {
    // Lock contention inside the careers service → skipped, not failed.
    if (err?.message?.includes("ALREADY_HELD") || err?.message?.includes("lock")) {
      return { ...outcome, durationMs: Date.now() - started, status: "skipped_lock", error: err?.message };
    }
    return { ...outcome, durationMs: Date.now() - started, status: "failed", error: err?.message || String(err) };
  }
}

async function runJobPortals(
  options: OrchestratedRunOptions,
  outcome: PipelineOutcome,
  finalizer: CrawlerRunFinalizer
): Promise<PipelineOutcome> {
  const started = Date.now();
  try {
    const { crawlPortalJobs } = await import("../portal-fetcher/crawler");
    const res = await crawlPortalJobs({
      portal: "all",
      keywords: options.profile.keywords,
      location: options.profile.location,
      maxPages: options.maxPages,
      triggeredBy: options.triggeredBy,
      crawlerRunId: options.crawlerRunId,
      finalizer,
    });

    if (res.metrics.status === "DAILY_LIMIT_REACHED") {
      return { ...outcome, durationMs: Date.now() - started, status: "skipped_lock", error: "DAILY_LIMIT_REACHED" };
    }

    const inserted = res.metrics.jobsInserted || 0;
    const updated = res.metrics.jobsUpdated || 0;
    const found = res.metrics.jobsDiscovered || 0;
    return {
      ...outcome,
      durationMs: Date.now() - started,
      jobsFound: found,
      jobsInserted: inserted,
      jobsUpdated: updated,
      failures: res.metrics.failedSources || 0,
      status:
        res.metrics.status === "FAILED"
          ? "failed"
          : res.metrics.failedSources > 0 || res.metrics.status === "PARTIAL_SUCCESS"
            ? "partial"
            : found === 0
              ? "empty"
              : "success",
    };
  } catch (err: any) {
    return { ...outcome, durationMs: Date.now() - started, status: "failed", error: err?.message || String(err) };
  }
}

async function runJobSpy(
  options: OrchestratedRunOptions,
  outcome: PipelineOutcome,
  finalizer: CrawlerRunFinalizer
): Promise<PipelineOutcome> {
  const started = Date.now();
  try {
    const { runJobSpyBulk } = await import("./jobspy-runner");
    const res = await runJobSpyBulk({
      keywords: options.profile.keywords,
      location: options.profile.location,
      sites: options.profile.jobspySites,
      write: true,
      finalizer,
    });
    // A board can be blocked without raising in the Node layer, so site-level
    // failures are counted alongside `errors`. Without this a run in which
    // every board was blocked was recorded as "empty" rather than "failed".
    const failedSites = res.siteReports.filter(
      (s) => s.status === "failed" || s.status === "unsupported"
    );
    const valid = res.validJobs;
    const anySiteDelivered = res.siteReports.some((s) => s.status === "ok" && s.acceptedCount > 0);

    // Surface WHICH sites failed and why on the outcome. Finalize() persists
    // `error` into CrawlerSourceRun.errorMessage (sliced to 500 chars); without
    // this a partial run shows failedJobs=3 with errorMessage=null and every
    // investigation has to start from raw CI logs.
    const failureDetail = [
      ...res.errors.slice(0, 3),
      ...failedSites.slice(0, 5).map((s) => `${s.site}: ${s.error ?? "SITE_FAILED"}`),
    ]
      .join(" | ")
      .slice(0, 500);

    return {
      ...outcome,
      durationMs: Date.now() - started,
      jobsFound: valid,
      jobsInserted: res.persistedCount,
      jobsUpdated: 0, // JobSpy path creates new records only
      failures: res.errors.length + failedSites.length,
      error: failureDetail || undefined,
      status:
        !anySiteDelivered && valid === 0
          ? "failed"
          : res.errors.length > 0 || failedSites.length > 0
            ? "partial"
            : valid === 0
              ? "empty"
              : "success",
    };
  } catch (err: any) {
    return { ...outcome, durationMs: Date.now() - started, status: "failed", error: err?.message || String(err) };
  }
}

async function runPlaywright(
  options: OrchestratedRunOptions,
  outcome: PipelineOutcome,
  finalizer: CrawlerRunFinalizer
): Promise<PipelineOutcome> {
  const started = Date.now();
  try {
    const { crawlPlaywrightJobs } = await import("../playwright-crawler");
    const { persistPlaywrightJobs } = await import("../playwright-crawler/persistence-bridge");
    const sources = (options.profile.playwrightSources as any[] | undefined) || undefined;

    const crawl = await crawlPlaywrightJobs({
      sources,
      query: options.profile.keywords[0],
      location: options.profile.location,
      country: "IN",
      maxPages: options.maxPages,
      triggeredBy: options.triggeredBy,
    });

    const validJobs = crawl.deduplicatedJobs;
    let persistMetrics = { jobsInserted: 0, jobsUpdated: 0, duplicatesSkipped: 0, jobsSkippedKnown: 0, expiredJobsDeactivated: 0 };
    if (validJobs.length > 0) {
      const m = await persistPlaywrightJobs(validJobs, [], options.crawlerRunId, true, finalizer);
      persistMetrics = {
        jobsInserted: m.jobsInserted,
        jobsUpdated: m.jobsUpdated,
        duplicatesSkipped: m.duplicatesSkipped,
        jobsSkippedKnown: m.jobsSkippedKnown,
        expiredJobsDeactivated: (m as any).expiredJobsDeactivated || 0,
      };
    }

    const failedProviders = crawl.providerStats.filter((p) => p.status === "failed");
    const partialProviders = crawl.providerStats.filter((p) => p.status === "partial");

    // Same observability contract as the jobspy pipeline: persist WHICH
    // providers failed and why into CrawlerSourceRun.errorMessage.
    const failureDetail = failedProviders
      .slice(0, 5)
      .map(
        (p) =>
          `${p.source}: ${p.errorCategory ?? "FAILED"}${p.errorMessage ? ` - ${p.errorMessage.slice(0, 120)}` : ""}`
      )
      .join(" | ")
      .slice(0, 500);

    return {
      ...outcome,
      durationMs: Date.now() - started,
      jobsFound: validJobs.length,
      jobsInserted: persistMetrics.jobsInserted,
      jobsUpdated: persistMetrics.jobsUpdated,
      failures: failedProviders.length,
      error: failureDetail || undefined,
      status:
        crawl.overallStatus === "failed"
          ? "failed"
          : crawl.overallStatus === "partial" || failedProviders.length > 0 || partialProviders.length > 0
            ? "partial"
            : validJobs.length === 0
              ? "empty"
              : "success",
    };
  } catch (err: any) {
    return { ...outcome, durationMs: Date.now() - started, status: "failed", error: err?.message || String(err) };
  }
}

// ─── Main orchestrated run ───────────────────────────────────────────────────

/**
 * Execute the orchestrated crawl. The caller must have acquired the run via
 * acquireOrchestratorRun() and pass the returned crawlerRunId.
 */
export async function executeOrchestratedRun(
  options: OrchestratedRunOptions
): Promise<OrchestratedRunResult> {
  const started = Date.now();
  const pipelines = options.pipelines || ALL_PIPELINES;

  const outcomes: PipelineOutcome[] = pipelines.map((p) => ({
    pipeline: p,
    status: "dispatch_failed",
    durationMs: 0,
    jobsFound: 0,
    jobsInserted: 0,
    jobsUpdated: 0,
    failures: 0,
  }));

  // Run-level finalization: one expiry sweep before pipelines persist, then a
  // single enrichment/counts/cache pass after ALL pipelines finish. Pipelines
  // report mutations into this finalizer rather than self-finalizing.
  const finalizer = createCrawlerRunFinalizer();
  await finalizer.begin();

  // Sequential execution keeps load identical to today's behavior (no
  // concurrency increase). One pipeline failing does not stop the others.
  try {
    for (let i = 0; i < pipelines.length; i++) {
      const pipeline = pipelines[i];
      const outcome = { ...outcomes[i], pipeline };
      try {
        switch (pipeline) {
          case "company-careers":
            outcomes[i] = await runCompanyCareers(options, outcome, finalizer);
            break;
          case "job-portals":
            outcomes[i] = await runJobPortals(options, outcome, finalizer);
            break;
          case "jobspy":
            outcomes[i] = await runJobSpy(options, outcome, finalizer);
            break;
          case "playwright":
            outcomes[i] = await runPlaywright(options, outcome, finalizer);
            break;
        }
      } catch (err: any) {
        outcomes[i] = { ...outcome, status: "failed", error: err?.message || String(err) };
      }
      console.log(`[Orchestrator] ${pipeline}: ${outcomes[i].status} (${outcomes[i].jobsFound} found, +${outcomes[i].jobsInserted} new)`);
    }
  } finally {
    // Always finalize (expiry/enrichment/counts/cache) even if a pipeline threw.
    const summary = await finalizer.finalize();
    console.log(
      `[Orchestrator] Run finalization: ${summary.expiredDeactivated} expired, ` +
      `${summary.changedJobs} changed jobs enriched=${summary.enrichmentRan}, counts=${summary.countsRefreshed}, ` +
      `cache=${summary.cacheInvalidated}`
    );
  }

  const failed = outcomes.filter((o) => o.status === "failed" || o.status === "dispatch_failed").length;
  const anySuccess = outcomes.some((o) => o.status === "success" || o.status === "empty" || o.status === "partial");
  const overallStatus: OrchestratedRunResult["overallStatus"] =
    failed === 0 ? "SUCCESS" : anySuccess ? "PARTIAL_SUCCESS" : "FAILED";

  const result: OrchestratedRunResult = {
    crawlerRunId: options.crawlerRunId,
    dayKey: options.dayKey,
    profileId: options.profile.id,
    triggeredBy: options.triggeredBy,
    pipelines: outcomes,
    overallStatus,
    durationMs: Date.now() - started,
    totalJobsFound: outcomes.reduce((s, o) => s + o.jobsFound, 0),
    totalInserted: outcomes.reduce((s, o) => s + o.jobsInserted, 0),
    totalUpdated: outcomes.reduce((s, o) => s + o.jobsUpdated, 0),
  };

  await finalizeOrchestratorRun(options.crawlerRunId, result);
  return result;
}
