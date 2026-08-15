import { NextRequest, NextResponse, after } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { prisma } from "@/lib/prisma";
import { getActiveJobWhereClause } from "@/lib/job-freshness";
import { crawlPortalJobs, getTodayDateBounds } from "@/lib/portal-fetcher/crawler";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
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
          startedAt: { lt: staleCutoff }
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
      // Find the last attempted non-skipped run
      latestRun = await prisma.crawlerRun.findFirst({
        where: { status: { not: "SKIPPED" } },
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
        include: {
          sourceRuns: {
            select: {
              source: true,
              status: true,
              rawJobs: true,
              validJobs: true,
              newJobs: true,
              updatedJobs: true,
              duplicateJobs: true,
              errorMessage: true,
              errorCategory: true,
            }
          }
        }
      });
    } catch (recentErr) {
      console.warn("[Admin Crawler Stats] Recent runs query error:", recentErr);
    }

    // 5. Source Breakdown (Aggregated per portal with explicit diagnostic reasons)
    const registeredSources = ["linkedin", "indeed", "wellfound", "internshala", "naukri", "foundit"];
    
    const sourceBreakdown = await Promise.all(
      registeredSources.map(async (src) => {
        try {
          const lastSourceRun = await prisma.crawlerSourceRun.findFirst({
            where: { source: src },
            orderBy: { startedAt: "desc" },
          });

          const lastSuccessfulRun = await prisma.crawlerSourceRun.findFirst({
            where: { source: src, status: "SUCCESS", rawJobs: { gt: 0 } },
            orderBy: { startedAt: "desc" },
          });

          const lastFailedRun = await prisma.crawlerSourceRun.findFirst({
            where: { source: src, status: "FAILED" },
            orderBy: { startedAt: "desc" },
          });

          const totalInDb = await prisma.job.count({
            where: { source: { equals: src, mode: "insensitive" } }
          });

          let status = "NEVER_RUN";
          let statusReason: string | null = null;

          if (!lastSourceRun) {
            status = "NEVER_RUN";
            statusReason = "No crawl attempt recorded for this source.";
          } else if (lastSourceRun.status === "RUNNING") {
            status = "RUNNING";
            statusReason = "Crawl currently in progress.";
          } else if (lastSourceRun.status === "SUCCESS" && lastSourceRun.rawJobs > 0) {
            status = "HEALTHY";
            statusReason = `Healthy pass: ${lastSourceRun.rawJobs} raw jobs fetched.`;
          } else if (lastSourceRun.status === "SUCCESS" && lastSourceRun.rawJobs === 0) {
            status = "PARTIAL";
            statusReason = lastSourceRun.errorMessage || "Provider request succeeded but returned 0 jobs.";
          } else if (lastSourceRun.status === "FAILED") {
            // DEGRADED vs FAILED: if the source has a historical success, it is degraded
            // (transient failure) rather than fully failed (never worked or misconfigured).
            if (lastSuccessfulRun) {
              status = "DEGRADED";
              statusReason = `Latest run failed (${lastSourceRun.errorCategory || "UNKNOWN_ERROR"}): ${lastSourceRun.errorMessage || "Unknown error"}. Last successful run had ${lastSuccessfulRun.rawJobs} jobs.`;
            } else {
              status = "FAILED";
              statusReason = lastSourceRun.errorMessage || lastSourceRun.errorCategory || "Source execution failed with no prior success.";
            }
          } else {
            status = "FAILED";
            statusReason = lastSourceRun.errorMessage || lastSourceRun.errorCategory || "Source execution failed.";
          }

          return {
            source: src,
            status,
            statusReason,
            lastAttemptedAt: lastSourceRun?.startedAt || null,
            lastSuccessfulAt: lastSuccessfulRun?.startedAt || lastSuccessfulRun?.finishedAt || null,
            lastFailedAt: lastFailedRun?.startedAt || lastFailedRun?.finishedAt || null,
            rawJobs: lastSourceRun?.rawJobs || 0,
            validJobs: lastSourceRun?.validJobs || 0,
            newJobs: lastSourceRun?.newJobs || 0,
            updatedJobs: lastSourceRun?.updatedJobs || 0,
            duplicateJobs: lastSourceRun?.duplicateJobs || 0,
            failedJobs: lastSourceRun?.status === "FAILED" ? 1 : 0,
            totalInDb,
            provider: lastSourceRun?.provider || (src === "internshala" ? "Direct" : "Apify"),
            latestError: lastSourceRun?.status === "FAILED" ? (lastSourceRun?.errorMessage || null) : null,
            latestErrorCategory: lastSourceRun?.status === "FAILED" ? (lastSourceRun?.errorCategory || null) : null,
            retryCount: lastSourceRun?.retryCount || 0,
          };
        } catch {
          return {
            source: src,
            status: "NEVER_RUN",
            statusReason: "Diagnostics query failed.",
            lastAttemptedAt: null,
            lastSuccessfulAt: null,
            lastFailedAt: null,
            rawJobs: 0,
            validJobs: 0,
            newJobs: 0,
            updatedJobs: 0,
            duplicateJobs: 0,
            failedJobs: 0,
            totalInDb: 0,
            provider: "Apify",
            latestError: null,
            latestErrorCategory: null,
            retryCount: 0,
          };
        }
      })
    );

    // 5b. Crawler Checkpoints (incremental watermark state per source)
    let checkpoints: any[] = [];
    try {
      const rows = await prisma.crawlerCheckpoint.findMany({
        orderBy: { lastAttemptedCrawlAt: "desc" },
      });
      checkpoints = rows.map((c) => ({
        source: c.source,
        lastSuccessfulCrawlAt: c.lastSuccessfulCrawlAt,
        lastAttemptedCrawlAt: c.lastAttemptedCrawlAt,
        lastRunStatus: c.lastRunStatus,
        lastError: c.lastError,
        lastErrorCategory: c.lastErrorCategory,
        newestPostingDate: c.newestPostingDate,
        oldestProcessedDate: c.oldestProcessedDate,
        lastCrawlWindowStart: c.lastCrawlWindowStart,
        jobsDiscovered: c.jobsDiscovered,
        jobsNew: c.jobsNew,
        jobsUpdated: c.jobsUpdated,
        jobsSkippedKnown: c.jobsSkippedKnown,
        duplicatesSkipped: c.duplicatesSkipped,
        jobsExpired: c.jobsExpired,
        jobsClosed: c.jobsClosed,
        jobsFailed: c.jobsFailed,
        detailPagesFetched: c.detailPagesFetched,
        detailPagesSkipped: c.detailPagesSkipped,
        providerRequests: c.providerRequests,
        lastRunDurationMs: c.lastRunDurationMs,
      }));
    } catch (cpErr) {
      console.warn("[Admin Crawler Stats] Checkpoint query error:", cpErr);
    }

    // 5c. Identity / date-quality metrics (all computed from real DB state)
    let identityMetrics = {
      withSourceJobKey: 0,
      withCanonicalUrlKey: 0,
      withFingerprint: 0,
      activeDatelessJobs: 0,
      activePostedInLast7Days: 0,
    };
    try {
      const [srcKey, urlKey, fp, dateless, last7d] = await Promise.all([
        prisma.job.count({ where: { sourceJobKey: { not: null } } }),
        prisma.job.count({ where: { canonicalUrlKey: { not: null } } }),
        prisma.job.count({ where: { fingerprint: { not: null } } }),
        prisma.job.count({ where: { isActive: true, postedAtDate: null } }),
        prisma.job.count({ where: { isActive: true, postedAtDate: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } } }),
      ]);
      identityMetrics = { withSourceJobKey: srcKey, withCanonicalUrlKey: urlKey, withFingerprint: fp, activeDatelessJobs: dateless, activePostedInLast7Days: last7d };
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

    return NextResponse.json({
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
    });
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
          startedAt: { lt: staleCutoff }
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

    // Full Crawl Trigger Mode
    const runningRun = await prisma.crawlerRun.findFirst({
      where: { status: "RUNNING" }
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

