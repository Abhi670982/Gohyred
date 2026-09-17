import { NextRequest, NextResponse, after } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { prisma } from "@/lib/prisma";
import { getActiveJobWhereClause } from "@/lib/job-freshness";
import { crawlPortalJobs, getTodayDateBounds } from "@/lib/portal-fetcher/crawler";
import { COMPANY_CAREER_TRIGGERS } from "@/lib/company-crawler/constants";

// Portal monitoring queries must EXCLUDE Company Careers crawler runs: careers
// runs reuse crawler_runs with distinct triggeredBy markers, and mixing them
// into portal stats would inflate counters, hijack the "last crawl summary",
// and let a long careers run block the portal trigger.
const PORTAL_RUN_FILTER = { triggeredBy: { notIn: [...COMPANY_CAREER_TRIGGERS] } };

export const dynamic = "force-dynamic";

// ─── Short in-memory cache (10s TTL) ──────────────────────────────────────
// Prevents overlapping polling requests from re-executing ~35 DB queries.
// In-memory only — does NOT survive across serverless cold starts, which is
// the correct behavior for a short-lived monitoring cache.
let cachedResponse: any = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 10_000; // 10 seconds

export async function GET() {
  try {
    // Serve from cache if fresh (< 10s old) — avoids re-executing ~35 DB queries
    // on every 15-second poll. Cache is per-process (serverless), so stale
    // data after cold start is acceptable for a monitoring dashboard.
    const now = Date.now();
    if (cachedResponse && (now - cacheTimestamp) < CACHE_TTL_MS) {
      return NextResponse.json(cachedResponse);
    }

    const adminUser = await verifyAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { startOfDay, endOfDay } = getTodayDateBounds();

    // 1. Safe Overview Job Metrics Queries (resilient to empty DB state)
    let totalJobsInDb = 0;
    let activeJobsCount = 0;
    let newJobsToday = 0;
    let updatedJobsToday = 0;
    let expiredJobsCount = 0;
    let failedJobsCount = 0;

    try {
      const [total, active, newToday, updatedToday, expired, failed] = await Promise.all([
        prisma.job.count(),
        prisma.job.count({ where: getActiveJobWhereClause() }),
        prisma.job.count({ where: { createdAt: { gte: startOfDay } } }),
        prisma.job.count({ where: { updatedAt: { gte: startOfDay }, createdAt: { lt: startOfDay } } }),
        prisma.job.count({ where: { isActive: false } }),
        prisma.failedJob.count(),
      ]);
      totalJobsInDb = total;
      activeJobsCount = active;
      newJobsToday = newToday;
      updatedJobsToday = updatedToday;
      expiredJobsCount = expired;
      failedJobsCount = failed;
    } catch (dbErr) {
      console.warn("[Admin Crawler Stats] Job count error (falling back to 0):", dbErr);
    }

    // 2. Recover Stale Locks on-the-fly and Query Crawler Runs
    const STALE_THRESHOLD_MS = 30 * 60 * 1000;
    try {
      const staleCutoff = new Date(Date.now() - STALE_THRESHOLD_MS);
      const runningStaleRuns = await prisma.crawlerRun.findMany({
        where: {
          status: "RUNNING",
          startedAt: { lt: staleCutoff },
          ...PORTAL_RUN_FILTER,
        },
        select: { id: true }
      });

      if (runningStaleRuns.length > 0) {
        const ids = runningStaleRuns.map(r => r.id);
        await prisma.crawlerSourceRun.updateMany({
          where: {
            crawlerRunId: { in: ids },
            status: "RUNNING"
          },
          data: {
            status: "FAILED",
            finishedAt: new Date(),
            errorMessage: "Run timed out / stale lock reclaimed"
          }
        });

        await prisma.crawlerRun.updateMany({
          where: { id: { in: ids } },
          data: {
            status: "FAILED",
            finishedAt: new Date(),
          }
        });
        console.log(`[Stale Lock Recovery Stats] Reclaimed ${ids.length} stale running crawl records.`);
      }
    } catch (err: any) {
      console.warn("[Stale Lock Recovery Stats Warning] Failed to recover stale locks:", err.message);
    }

    let latestRun = null;
    let automaticRunsToday = 0;
    let manualRunsToday = 0;
    let nextScheduledCrawl: string | null = null;

    try {
      // Find the last attempted non-skipped run (portal only — excludes careers)
      latestRun = await prisma.crawlerRun.findFirst({
        where: { status: { not: "SKIPPED" }, ...PORTAL_RUN_FILTER },
        orderBy: { startedAt: "desc" },
        include: { sourceRuns: true },
      });

      automaticRunsToday = await prisma.crawlerRun.count({
        where: {
          triggeredBy: { in: ["GH_ACTIONS_SCHEDULED", "SCHEDULER"] },
          startedAt: { gte: startOfDay, lte: endOfDay },
          status: { in: ["SUCCESS", "PARTIAL_SUCCESS", "FAILED"] }
        }
      });

      manualRunsToday = await prisma.crawlerRun.count({
        where: {
          triggeredBy: { in: ["ADMIN_MANUAL", "MANUAL_ADMIN", "GH_ACTIONS_MANUAL", "MANUAL_CLI"] },
          startedAt: { gte: startOfDay, lte: endOfDay },
          status: { in: ["SUCCESS", "PARTIAL_SUCCESS", "FAILED"] }
        }
      });

      const getNextScheduledCrawlUTC = (): Date => {
        const now = new Date();
        const year = now.getUTCFullYear();
        const month = now.getUTCMonth();
        const date = now.getUTCDate();
        
        const candidates = [
          new Date(Date.UTC(year, month, date, 0, 0, 0)),
          new Date(Date.UTC(year, month, date, 8, 0, 0)),
          new Date(Date.UTC(year, month, date, 16, 0, 0)),
          new Date(Date.UTC(year, month, date + 1, 0, 0, 0)),
        ];
        
        for (const time of candidates) {
          if (time.getTime() > now.getTime()) {
            return time;
          }
        }
        return candidates[0];
      };
      
      nextScheduledCrawl = getNextScheduledCrawlUTC().toISOString();
    } catch (runErr) {
      console.warn("[Admin Crawler Stats] CrawlerRun query error:", runErr);
    }

    const isRunning = latestRun && latestRun.status === "RUNNING";
    const crawlerStatus = isRunning
      ? "RUNNING"
      : latestRun
      ? latestRun.status
      : "IDLE";

    // 3. Provider Call & Failure Diagnostics (Today's statistics)
    const providerStats = {
      apify: { requests: 0, retries: 0, failures: 0 },
      brightdata: { requests: 0, retries: 0, failures: 0 },
      serpapi: { requests: 0, retries: 0, failures: 0 },
    };

    try {
      const todaySourceRuns = await prisma.crawlerSourceRun.findMany({
        where: { startedAt: { gte: startOfDay, lte: endOfDay } }
      });

      for (const sr of todaySourceRuns) {
        const providerName = (sr.provider || "").toLowerCase();
        if (providerName.includes("apify")) {
          providerStats.apify.requests += sr.pagesAttempted || 1;
          providerStats.apify.retries += sr.retryCount || 0;
          if (sr.status === "FAILED") providerStats.apify.failures++;
        } else if (providerName.includes("brightdata") || providerName.includes("proxy")) {
          providerStats.brightdata.requests += sr.pagesAttempted || 1;
          providerStats.brightdata.retries += sr.retryCount || 0;
          if (sr.status === "FAILED") providerStats.brightdata.failures++;
        } else if (providerName.includes("serp") || providerName.includes("serpapi")) {
          providerStats.serpapi.requests += sr.pagesAttempted || 1;
          providerStats.serpapi.retries += sr.retryCount || 0;
          if (sr.status === "FAILED") providerStats.serpapi.failures++;
        }
      }
    } catch (provErr) {
      console.warn("[Admin Crawler Stats] Provider stats error:", provErr);
    }

    // 4. Fetch Recent Crawler Runs History (Last 10)
    let recentRuns: any[] = [];
    try {
      recentRuns = await prisma.crawlerRun.findMany({
        take: 10,
        orderBy: { startedAt: "desc" },
        where: PORTAL_RUN_FILTER,
        select: {
          id: true, startedAt: true, finishedAt: true, durationMs: true,
          status: true, triggeredBy: true, jobsFetched: true, newJobs: true,
          updatedJobs: true, duplicateJobs: true, expiredJobs: true,
          failedSources: true, successfulSources: true,
          sourceRuns: {
            select: {
              source: true, status: true, rawJobs: true, validJobs: true,
              newJobs: true, updatedJobs: true, duplicateJobs: true,
              errorMessage: true, errorCategory: true,
            }
          }
        }
      });
    } catch (recentErr) {
      console.warn("[Admin Crawler Stats] Recent runs query error:", recentErr);
    }

    // 5. Source Breakdown (Aggregated per portal with explicit diagnostic reasons)
    // OPTIMIZED: Batch queries instead of per-source 4-query loop (24 queries → 4 batch queries).
    const registeredSources = ["linkedin", "indeed", "wellfound", "internshala", "naukri", "foundit"];

    let sourceBreakdown: any[] = [];
    try {
      // Batch 1: Last source run per source (all time)
      const lastRunsRaw = await prisma.$queryRawUnsafe<any[]>(`
        SELECT DISTINCT ON ("source")
          "id", "source", "status", "startedAt", "finishedAt",
          "rawJobs", "validJobs", "newJobs", "updatedJobs", "duplicateJobs",
          "provider", "errorMessage", "errorCategory", "retryCount"
        FROM "crawler_source_runs"
        WHERE "source" IN (${registeredSources.map(s => `'${s}'`).join(',')})
        ORDER BY "source", "startedAt" DESC
      `);
      const lastRunMap = new Map<string, any>();
      for (const row of lastRunsRaw) lastRunMap.set(row.source, row);

      // Batch 2: Last successful run per source (rawJobs > 0)
      const lastSuccessRaw = await prisma.$queryRawUnsafe<any[]>(`
        SELECT DISTINCT ON ("source")
          "source", "startedAt", "finishedAt", "rawJobs"
        FROM "crawler_source_runs"
        WHERE "source" IN (${registeredSources.map(s => `'${s}'`).join(',')})
          AND "status" = 'SUCCESS' AND "rawJobs" > 0
        ORDER BY "source", "startedAt" DESC
      `);
      const lastSuccessMap = new Map<string, any>();
      for (const row of lastSuccessRaw) lastSuccessMap.set(row.source, row);

      // Batch 3: Last failed run per source
      const lastFailedRaw = await prisma.$queryRawUnsafe<any[]>(`
        SELECT DISTINCT ON ("source")
          "source", "startedAt", "finishedAt"
        FROM "crawler_source_runs"
        WHERE "source" IN (${registeredSources.map(s => `'${s}'`).join(',')})
          AND "status" = 'FAILED'
        ORDER BY "source", "startedAt" DESC
      `);
      const lastFailedMap = new Map<string, any>();
      for (const row of lastFailedRaw) lastFailedMap.set(row.source, row);

      // Batch 4: Job counts per source (single groupBy)
      const jobCountsRaw = await prisma.job.groupBy({
        by: ['source'],
        where: { source: { in: registeredSources, mode: 'insensitive' } },
        _count: { id: true },
      });
      const jobCountMap = new Map<string, number>();
      for (const row of jobCountsRaw) jobCountMap.set((row.source || '').toLowerCase(), row._count.id);

      // Compute status in JavaScript (no additional DB queries)
      sourceBreakdown = registeredSources.map((src) => {
        const lastRun = lastRunMap.get(src);
        const lastSuccess = lastSuccessMap.get(src);
        const lastFailed = lastFailedMap.get(src);
        const totalInDb = jobCountMap.get(src) || 0;

        let status = "NEVER_RUN";
        let statusReason: string | null = null;

        if (!lastRun) {
          status = "NEVER_RUN";
          statusReason = "No crawl attempt recorded for this source.";
        } else if (lastRun.status === "RUNNING") {
          status = "RUNNING";
          statusReason = "Crawl currently in progress.";
        } else if (lastRun.status === "SUCCESS" && lastRun.rawJobs > 0) {
          status = "HEALTHY";
          statusReason = `Healthy pass: ${lastRun.rawJobs} raw jobs fetched.`;
        } else if (lastRun.status === "SUCCESS" && lastRun.rawJobs === 0) {
          status = "PARTIAL";
          statusReason = lastRun.errorMessage || "Provider request succeeded but returned 0 jobs.";
        } else if (lastRun.status === "FAILED") {
          if (lastSuccess) {
            status = "DEGRADED";
            statusReason = `Latest run failed (${lastRun.errorCategory || "UNKNOWN_ERROR"}): ${lastRun.errorMessage || "Unknown error"}. Last successful run had ${lastSuccess.rawJobs} jobs.`;
          } else {
            status = "FAILED";
            statusReason = lastRun.errorMessage || lastRun.errorCategory || "Source execution failed with no prior success.";
          }
        } else {
          status = "FAILED";
          statusReason = lastRun.errorMessage || lastRun.errorCategory || "Source execution failed.";
        }

        return {
          source: src,
          status,
          statusReason,
          lastAttemptedAt: lastRun?.startedAt || null,
          lastSuccessfulAt: lastSuccess?.startedAt || lastSuccess?.finishedAt || null,
          lastFailedAt: lastFailed?.startedAt || lastFailed?.finishedAt || null,
          rawJobs: lastRun?.rawJobs || 0,
          validJobs: lastRun?.validJobs || 0,
          newJobs: lastRun?.newJobs || 0,
          updatedJobs: lastRun?.updatedJobs || 0,
          duplicateJobs: lastRun?.duplicateJobs || 0,
          failedJobs: lastRun?.status === "FAILED" ? 1 : 0,
          totalInDb,
          provider: lastRun?.provider || (src === "internshala" ? "Direct" : "Apify"),
          latestError: lastRun?.status === "FAILED" ? (lastRun?.errorMessage || null) : null,
          latestErrorCategory: lastRun?.status === "FAILED" ? (lastRun?.errorCategory || null) : null,
          retryCount: lastRun?.retryCount || 0,
        };
      });
    } catch (srcErr) {
      console.warn("[Admin Crawler Stats] Source breakdown batch error:", srcErr);
      // Return empty source breakdown on error
      sourceBreakdown = registeredSources.map((src) => ({
        source: src, status: "NEVER_RUN", statusReason: "Diagnostics query failed.",
        lastAttemptedAt: null, lastSuccessfulAt: null, lastFailedAt: null,
        rawJobs: 0, validJobs: 0, newJobs: 0, updatedJobs: 0, duplicateJobs: 0,
        failedJobs: 0, totalInDb: 0, provider: "Apify",
        latestError: null, latestErrorCategory: null, retryCount: 0,
      }));
    }

    // 5b. Crawler Checkpoints (incremental watermark state per source)
    let checkpoints: any[] = [];
    try {
      const rows = await prisma.crawlerCheckpoint.findMany({
        orderBy: { lastAttemptedCrawlAt: "desc" },
        select: {
          source: true, lastSuccessfulCrawlAt: true, lastAttemptedCrawlAt: true,
          lastRunStatus: true, lastError: true, lastErrorCategory: true,
          newestPostingDate: true, oldestProcessedDate: true,
          lastCrawlWindowStart: true, jobsDiscovered: true, jobsNew: true,
          jobsUpdated: true, jobsSkippedKnown: true, duplicatesSkipped: true,
          jobsExpired: true, jobsClosed: true, jobsFailed: true,
          detailPagesFetched: true, detailPagesSkipped: true,
          providerRequests: true, lastRunDurationMs: true,
        },
      });
      checkpoints = rows;
    } catch (cpErr) {
      console.warn("[Admin Crawler Stats] Checkpoint query error:", cpErr);
    }

    // 5c. Identity / date-quality metrics (single raw SQL query instead of 5 separate COUNTs)
    let identityMetrics = {
      withSourceJobKey: 0,
      withCanonicalUrlKey: 0,
      withFingerprint: 0,
      activeDatelessJobs: 0,
      activePostedInLast7Days: 0,
    };
    try {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const idRows = await prisma.$queryRawUnsafe<any[]>(`
        SELECT
          COUNT(*) FILTER (WHERE "sourceJobKey" IS NOT NULL)::int AS "withSourceJobKey",
          COUNT(*) FILTER (WHERE "canonicalUrlKey" IS NOT NULL)::int AS "withCanonicalUrlKey",
          COUNT(*) FILTER (WHERE "fingerprint" IS NOT NULL)::int AS "withFingerprint",
          COUNT(*) FILTER (WHERE "isActive" = true AND "postedAtDate" IS NULL)::int AS "activeDatelessJobs",
          COUNT(*) FILTER (WHERE "isActive" = true AND "postedAtDate" >= $1)::int AS "activePostedInLast7Days"
        FROM "jobs"
      `, sevenDaysAgo);
      if (idRows?.[0]) identityMetrics = idRows[0];
    } catch (idErr) {
      console.warn("[Admin Crawler Stats] Identity metrics error:", idErr);
    }

    // 6. Recent Error Logs (Failed source runs or logged failed jobs)
    let errorLogs: any[] = [];
    try {
      const failedSourceRuns = await prisma.crawlerSourceRun.findMany({
        where: {
          OR: [
            { status: "FAILED" },
            { errorMessage: { not: null } }
          ]
        },
        take: 15,
        orderBy: { startedAt: "desc" }
      });

      errorLogs = failedSourceRuns.map((sr) => ({
        id: sr.id,
        source: sr.source,
        timestamp: sr.startedAt,
        errorCategory: sr.errorCategory || "HTTP_ERROR",
        errorMessage: sr.errorMessage || "Crawler source execution failed",
        httpStatus: sr.httpStatus || 500,
        retryCount: sr.retryCount || 0,
        usedFallback: sr.usedFallback || false,
      }));
    } catch (errLogsErr) {
      console.warn("[Admin Crawler Stats] Error logs query error:", errLogsErr);
    }

    const responseBody = {
      success: true,
      data: {
        crawlerStatus,
        schedule: {
          automaticRunsToday,
          maxAutomaticRuns: 3,
          remainingAutomaticRuns: Math.max(0, 3 - automaticRunsToday),
          nextScheduledCrawl,
          manualRunsToday,
        },
        overview: {
          totalJobsInDb,
          activeJobs: activeJobsCount,
          newJobsToday,
          updatedJobsToday,
          expiredJobsRemoved: expiredJobsCount,
          duplicateJobsToday: latestRun?.duplicateJobs || 0,
          failedJobs: failedJobsCount,
        },
        providerStats,
        lastCrawl: latestRun ? {
          startedAt: latestRun.startedAt,
          finishedAt: latestRun.finishedAt,
          durationMs: latestRun.durationMs,
          status: latestRun.status,
          jobsFetched: latestRun.jobsFetched,
          newJobs: latestRun.newJobs,
          updatedJobs: latestRun.updatedJobs,
          duplicateJobs: latestRun.duplicateJobs,
          expiredJobs: latestRun.expiredJobs,
          failedSources: latestRun.failedSources,
          successfulSources: latestRun.successfulSources,
          triggeredBy: latestRun.triggeredBy,
        } : null,
        sourceBreakdown,
        recentRuns,
        errorLogs,
        checkpoints,
        identityMetrics,
      }
    };

    // Store in short-lived in-memory cache (10s TTL)
    cachedResponse = responseBody;
    cacheTimestamp = Date.now();

    return NextResponse.json(responseBody);
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to fetch crawler diagnostics stats");
  }
}

/**
 * POST /api/admin/crawler-stats
 * Admin manual trigger: Run Crawl Now OR Single Source Diagnostic Test
 */
export async function POST(req: NextRequest) {
  try {
    const adminUser = await verifyAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    let targetSource: string | null = null;
    try {
      const body = await req.json();
      if (body && typeof body.source === "string") {
        targetSource = body.source.toLowerCase();
      }
    } catch {}

    // Diagnostic Single Source Run Mode (Executes synchronously for instant feedback)
    if (targetSource) {
      console.log(`[Admin Diagnostic Test] Running controlled crawl test for single source: "${targetSource}"...`);
      const crawlRes = await crawlPortalJobs({
        portal: targetSource as any,
        location: "India",
        maxPages: 1,
        triggeredBy: "MANUAL_ADMIN",
      });

      const sourceRun = crawlRes.crawlerRunId
        ? await prisma.crawlerSourceRun.findFirst({
            where: { crawlerRunId: crawlRes.crawlerRunId, source: targetSource },
          })
        : null;
      const perSource = crawlRes.perSource?.[0];
      const persistRes = perSource?.persist || { jobsInserted: 0, jobsUpdated: 0, jobsSkippedKnown: 0, duplicatesSkipped: 0 };

      return NextResponse.json({
        success: true,
        source: targetSource,
        status: sourceRun?.status || crawlRes.metrics.status,
        provider: sourceRun?.provider || "Apify",
        metrics: {
          rawJobs: sourceRun?.rawJobs || crawlRes.jobs.length,
          validJobs: sourceRun?.validJobs || crawlRes.jobs.length,
          jobsInserted: persistRes.jobsInserted,
          jobsUpdated: persistRes.jobsUpdated,
          jobsSkippedKnown: persistRes.jobsSkippedKnown,
          duplicatesSkipped: persistRes.duplicatesSkipped,
          durationMs: sourceRun?.durationMs || crawlRes.metrics.durationMs,
        },
        errorMessage: sourceRun?.errorMessage || (crawlRes.errors.length > 0 ? crawlRes.errors.join("; ") : null),
        errorCategory: sourceRun?.errorCategory || null,
      });
    }

    // Reclaim stale locks first
    const STALE_THRESHOLD_MS = 30 * 60 * 1000;
    try {
      const staleCutoff = new Date(Date.now() - STALE_THRESHOLD_MS);
      const runningStaleRuns = await prisma.crawlerRun.findMany({
        where: {
          status: "RUNNING",
          startedAt: { lt: staleCutoff },
          ...PORTAL_RUN_FILTER,
        },
        select: { id: true }
      });

      if (runningStaleRuns.length > 0) {
        const ids = runningStaleRuns.map(r => r.id);
        await prisma.crawlerSourceRun.updateMany({
          where: {
            crawlerRunId: { in: ids },
            status: "RUNNING"
          },
          data: {
            status: "FAILED",
            finishedAt: new Date(),
            errorMessage: "Run timed out / stale lock reclaimed"
          }
        });

        await prisma.crawlerRun.updateMany({
          where: { id: { in: ids } },
          data: {
            status: "FAILED",
            finishedAt: new Date(),
          }
        });
      }
    } catch (err: any) {
      console.warn("[Stale Lock Recovery POST Warning] Failed to recover stale locks:", err.message);
    }

    // Full Crawl Trigger Mode (portal only — a careers run must never block it)
    const runningRun = await prisma.crawlerRun.findFirst({
      where: { status: "RUNNING", ...PORTAL_RUN_FILTER }
    });

    if (runningRun) {
      return NextResponse.json({
        success: false,
        status: "ALREADY_RUNNING",
        message: "A crawler run is already in progress.",
        runId: runningRun.id,
        data: {
          crawlerRunId: runningRun.id,
          startedAt: runningRun.startedAt,
          triggeredBy: runningRun.triggeredBy,
        }
      }, { status: 409 });
    }

    const crawlerRun = await prisma.crawlerRun.create({
      data: {
        status: "RUNNING",
        triggeredBy: "ADMIN_MANUAL",
        startedAt: new Date(),
        totalSources: 6,
      }
    });

    console.log(`[Admin Manual Trigger] Admin ${adminUser.email} initiated background crawl pass (runId: ${crawlerRun.id})...`);

    after(async () => {
      console.log(`[Admin Manual Crawl Background] Executing portal crawl pass for runId ${crawlerRun.id}...`);
      try {
        const crawlRes = await crawlPortalJobs({
          portal: "all",
          location: "India",
          maxPages: 3,
          triggeredBy: "ADMIN_MANUAL",
          crawlerRunId: crawlerRun.id,
        });

        console.log(`[Admin Manual Crawl Background Complete] Run ${crawlerRun.id} completed. Discovered: ${crawlRes.metrics.jobsDiscovered}, New: ${crawlRes.metrics.jobsInserted || 0}, Updated: ${crawlRes.metrics.jobsUpdated || 0}, Known-skipped: ${crawlRes.metrics.jobsSkippedKnown || 0}.`);
      } catch (err: any) {
        console.error(`[Admin Manual Crawl Background Error] Run ${crawlerRun.id} failed:`, err.message || err);
        try {
          await prisma.crawlerRun.update({
            where: { id: crawlerRun.id },
            data: {
              status: "FAILED",
              finishedAt: new Date(),
              errorCount: 1,
            }
          });
        } catch {}
      }
    });

    return NextResponse.json({
      success: true,
      runId: crawlerRun.id,
      status: "RUNNING",
      message: "Crawler started successfully",
      data: {
        crawlerRunId: crawlerRun.id,
        status: "RUNNING",
        startedAt: crawlerRun.startedAt,
      }
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to execute manual crawl");
  }
}

