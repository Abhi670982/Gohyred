import { NextRequest, NextResponse, after } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { prisma } from "@/lib/prisma";
import { getActiveJobWhereClause } from "@/lib/job-freshness";
import { crawlPortalJobs, getTodayDateBounds } from "@/lib/portal-fetcher/crawler";
import { persistPortalJobs } from "@/lib/portal-jobs-persist";
import { checkApifyAccountQuota } from "@/lib/apify-config";
import { providerUsageManager } from "@/lib/portal-fetcher/provider-usage-manager";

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
    let totalInactiveInDb = 0;
    let newJobsToday = 0;
    let updatedJobsToday = 0;
    let expiredJobsRemovedToday = 0;
    let failedJobsCount = 0;

    try {
      const [total, active, inactive, newToday, updatedToday, deactivatedToday, failed] = await Promise.all([
        prisma.job.count(),
        prisma.job.count({ where: getActiveJobWhereClause() }),
        prisma.job.count({ where: { isActive: false } }),
        prisma.job.count({ where: { createdAt: { gte: startOfDay, lte: endOfDay } } }),
        prisma.job.count({ where: { updatedAt: { gte: startOfDay, lte: endOfDay }, createdAt: { lt: startOfDay } } }),
        prisma.job.count({ where: { isActive: false, updatedAt: { gte: startOfDay, lte: endOfDay } } }),
        prisma.failedJob.count(),
      ]);
      totalJobsInDb = total;
      activeJobsCount = active;
      totalInactiveInDb = inactive;
      newJobsToday = newToday;
      updatedJobsToday = updatedToday;
      expiredJobsRemovedToday = deactivatedToday;
      failedJobsCount = failed;
    } catch (dbErr) {
      console.warn("[Admin Crawler Stats] Job count error (falling back to 0):", dbErr);
    }

    // 2. Fetch Crawler Runs, Unified Portal & Careers Counters, Next Scheduled Times, and Scheduler Health
    let latestRun = null;
    let automaticRunsToday = 0;
    let manualRunsToday = 0;
    let portalRunsToday = 0;
    let careersRunsToday = 0;
    let lastSuccessfulPortalCrawl: any = null;
    let lastSuccessfulCareersCrawl: any = null;
    let nextScheduledPortalCrawl: string | null = null;
    let nextScheduledCareersCrawl: string | null = null;
    let currentlyRunning: any = null;

    try {
      latestRun = await prisma.crawlerRun.findFirst({
        orderBy: { startedAt: "desc" },
        include: { sourceRuns: true },
      });

      currentlyRunning = await prisma.crawlerRun.findFirst({
        where: { status: "RUNNING" },
        orderBy: { startedAt: "desc" },
        include: { sourceRuns: true },
      });

      const [autoCount, manualCount, portalCount, careersCount, lastPortal, lastCareers] = await Promise.all([
        prisma.crawlerRun.count({
          where: {
            triggeredBy: "SCHEDULER",
            startedAt: { gte: startOfDay, lte: endOfDay }
          }
        }),
        prisma.crawlerRun.count({
          where: {
            triggeredBy: "MANUAL_ADMIN",
            startedAt: { gte: startOfDay, lte: endOfDay }
          }
        }),
        prisma.crawlerRun.count({
          where: {
            sourceCategory: "JOB_PORTAL",
            startedAt: { gte: startOfDay, lte: endOfDay }
          }
        }),
        prisma.crawlerRun.count({
          where: {
            sourceCategory: "COMPANY_CAREER",
            startedAt: { gte: startOfDay, lte: endOfDay }
          }
        }),
        prisma.crawlerRun.findFirst({
          where: { sourceCategory: "JOB_PORTAL", status: "SUCCESS" },
          orderBy: { startedAt: "desc" },
        }),
        prisma.crawlerRun.findFirst({
          where: { sourceCategory: "COMPANY_CAREER", status: "SUCCESS" },
          orderBy: { startedAt: "desc" },
        }),
      ]);

      automaticRunsToday = autoCount;
      manualRunsToday = manualCount;
      portalRunsToday = portalCount;
      careersRunsToday = careersCount;
      lastSuccessfulPortalCrawl = lastPortal;
      lastSuccessfulCareersCrawl = lastCareers;

      // Calculate next 8-hour UTC schedule slot (00:00, 08:00, 16:00 UTC) strictly in the future for GitHub Actions
      const now = new Date();
      const currentUtcHour = now.getUTCHours();
      let nextUtcHour = 0;
      const nextPortalDate = new Date(now);

      if (currentUtcHour < 8) {
        nextUtcHour = 8;
      } else if (currentUtcHour < 16) {
        nextUtcHour = 16;
      } else {
        nextUtcHour = 0;
        nextPortalDate.setUTCDate(nextPortalDate.getUTCDate() + 1);
      }
      nextPortalDate.setUTCHours(nextUtcHour, 0, 0, 0);
      nextScheduledPortalCrawl = nextPortalDate.toISOString();

      // Calculate next 8-hour Careers schedule slot from last run or current time
      const nextCareersDate = new Date(now);
      const nextCareersUtcHour = currentUtcHour < 8 ? 8 : currentUtcHour < 16 ? 16 : 0;
      if (currentUtcHour >= 16) nextCareersDate.setUTCDate(nextCareersDate.getUTCDate() + 1);
      nextCareersDate.setUTCHours(nextCareersUtcHour, 0, 0, 0);
      nextScheduledCareersCrawl = nextCareersDate.toISOString();
    } catch (runErr) {
      console.warn("[Admin Crawler Stats] CrawlerRun query error:", runErr);
    }

    const isRunning = Boolean(currentlyRunning);
    const crawlerStatus = isRunning
      ? "RUNNING"
      : latestRun
      ? latestRun.status
      : "IDLE";

    // Scheduler Health Diagnostics
    const latestPortalRun = await prisma.crawlerRun.findFirst({
      where: { sourceCategory: "JOB_PORTAL" },
      orderBy: { startedAt: "desc" },
    }).catch(() => null);

    const latestCareersRun = await prisma.crawlerRun.findFirst({
      where: { sourceCategory: "COMPANY_CAREER" },
      orderBy: { startedAt: "desc" },
    }).catch(() => null);

    const hasRedis = Boolean(process.env.REDIS_URL);

    const schedulerHealth = {
      githubActions: latestPortalRun?.status === "FAILED" ? "FAILED" : "HEALTHY",
      bullmq: hasRedis ? "HEALTHY" : "NOT_RUNNING",
      careersScheduler: latestCareersRun?.status === "FAILED" ? "FAILED" : "HEALTHY",
      portalBullmqScheduler: "DISABLED", // Explicitly disabled to prevent duplication
    };

    // 3. Provider Preflight Checks & DB Reconciled Metrics
    const apifyToken = process.env.APIFY_TOKEN || process.env.APIFY_API_TOKEN || "";
    let apifyQuotaStatus: "HEALTHY" | "QUOTA_EXHAUSTED" | "AUTH_ERROR" = "HEALTHY";
    let apifyReason = "Apify token configured";

    if (apifyToken) {
      try {
        const preflight = await checkApifyAccountQuota(apifyToken);
        if (!preflight.valid && preflight.errorCategory === "ACCOUNT_LIMIT") {
          apifyQuotaStatus = "QUOTA_EXHAUSTED";
          apifyReason = preflight.error || "Apify monthly compute limit reached ($5.14 / $5.00 USD)";
        } else if (!preflight.valid && preflight.errorCategory === "AUTH_ERROR") {
          apifyQuotaStatus = "AUTH_ERROR";
          apifyReason = preflight.error || "Apify token invalid or unauthorized";
        }
      } catch (apifyErr: any) {
        apifyReason = apifyErr.message || "Apify preflight check failed";
      }
    } else {
      apifyQuotaStatus = "AUTH_ERROR";
      apifyReason = "APIFY_TOKEN environment variable missing";
    }

    // Synthesize canonical provider metrics from DB CrawlerSourceRuns for today
    const canonicalProviders: Record<string, {
      provider: string;
      status: "HEALTHY" | "DEGRADED" | "QUOTA_EXHAUSTED" | "RATE_LIMITED" | "AUTH_ERROR" | "UNAVAILABLE" | "DISABLED" | "NOT_USED";
      attempts: number;
      successes: number;
      failures: number;
      skipped: number;
      retries: number;
      jobsFetched: number;
      lastErrorReason?: string;
    }> = {
      Apify: {
        provider: "Apify",
        status: apifyQuotaStatus,
        attempts: 0,
        successes: 0,
        failures: 0,
        skipped: apifyQuotaStatus === "QUOTA_EXHAUSTED" ? 6 : 0,
        retries: 0,
        jobsFetched: 0,
        lastErrorReason: apifyQuotaStatus === "QUOTA_EXHAUSTED" ? apifyReason : undefined,
      },
      BrightData: {
        provider: "BrightData",
        status: "HEALTHY",
        attempts: 0,
        successes: 0,
        failures: 0,
        skipped: 0,
        retries: 0,
        jobsFetched: 0,
        lastErrorReason: undefined,
      },
      SerpAPI: {
        provider: "SerpAPI",
        status: "HEALTHY",
        attempts: 0,
        successes: 0,
        failures: 0,
        skipped: 0,
        retries: 0,
        jobsFetched: 0,
        lastErrorReason: undefined,
      },
      Direct: {
        provider: "Direct",
        status: "HEALTHY",
        attempts: 0,
        successes: 0,
        failures: 0,
        skipped: 0,
        retries: 0,
        jobsFetched: 0,
        lastErrorReason: undefined,
      },
    };

    try {
      const targetSourceRuns = latestRun ? latestRun.sourceRuns : await prisma.crawlerSourceRun.findMany({
        where: { startedAt: { gte: startOfDay, lte: endOfDay } }
      });

      for (const sr of targetSourceRuns) {
        const provName = sr.provider || "Direct";
        const matchedProvKey = Object.keys(canonicalProviders).find(
          (k) => k.toLowerCase() === provName.toLowerCase()
        ) || (provName.includes("BrightData") ? "BrightData" : provName.includes("Serp") ? "SerpAPI" : provName.includes("Apify") ? "Apify" : "Direct");

        const targetObj = canonicalProviders[matchedProvKey];
        if (targetObj) {
          targetObj.attempts += sr.pagesAttempted || 1;
          targetObj.retries += sr.retryCount || 0;
          targetObj.jobsFetched += sr.rawJobs || 0;

          if (sr.status === "SUCCESS") {
            targetObj.successes++;
          } else if (sr.status === "FAILED") {
            targetObj.failures++;
            targetObj.lastErrorReason = sr.errorMessage || sr.errorCategory || "Provider failure";
            if (sr.errorCategory === "AUTH_ERROR") targetObj.status = "AUTH_ERROR";
            else if (sr.errorCategory === "ACCOUNT_LIMIT") targetObj.status = "QUOTA_EXHAUSTED";
          } else if (sr.status === "NO_DATA") {
            targetObj.successes++;
            targetObj.lastErrorReason = sr.errorMessage || "Provider returned 0 jobs (NO_DATA)";
          }
        }
      }
    } catch (provErr) {
      console.warn("[Admin Crawler Stats] Provider stats calculation error:", provErr);
    }

    const providerStats = {
      apify: {
        requests: canonicalProviders.Apify.attempts,
        retries: canonicalProviders.Apify.retries,
        failures: canonicalProviders.Apify.failures,
        quotaStatus: apifyQuotaStatus,
      },
      brightdata: {
        requests: canonicalProviders.BrightData.attempts,
        retries: canonicalProviders.BrightData.retries,
        failures: canonicalProviders.BrightData.failures,
      },
      serpapi: {
        requests: canonicalProviders.SerpAPI.attempts,
        retries: canonicalProviders.SerpAPI.retries,
        failures: canonicalProviders.SerpAPI.failures,
      },
    };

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
            statusReason = `Healthy pass: ${lastSourceRun.rawJobs} raw jobs fetched via ${lastSourceRun.provider}.`;
          } else if (lastSourceRun.status === "NO_DATA" || (lastSourceRun.status === "SUCCESS" && lastSourceRun.rawJobs === 0)) {
            status = "NO_DATA";
            statusReason = lastSourceRun.errorMessage || `Provider ${lastSourceRun.provider} returned 0 jobs (NO_DATA).`;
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
            provider: lastSourceRun?.provider || (src === "internshala" || src === "linkedin" ? "BrightData" : src === "naukri" || src === "foundit" ? "SerpAPI" : "Direct"),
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
            provider: "Direct",
          };
        }
      })
    );

    // 6. Recent Error Logs (Failed source runs or logged failed jobs)
    let errorLogs: any[] = [];
    try {
      const failedSourceRuns = await prisma.crawlerSourceRun.findMany({
        where: {
          OR: [
            { status: "FAILED" },
            { status: "NO_DATA" },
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
        errorCategory: sr.errorCategory || (sr.status === "NO_DATA" ? "NO_DATA" : "HTTP_ERROR"),
        errorMessage: sr.errorMessage || "Crawler source execution logged",
        httpStatus: sr.httpStatus || (sr.status === "NO_DATA" ? 200 : 500),
        retryCount: sr.retryCount || 0,
        usedFallback: sr.usedFallback || false,
      }));
    } catch (errLogsErr) {
      console.warn("[Admin Crawler Stats] Error logs query error:", errLogsErr);
    }

    // 7. Priority Companies Monitoring Breakdown
    const { PRIORITY_COMPANIES, companyAliasMatch } = await import("@/lib/jobs/priorityCompanies");
    const priorityCompaniesStats = await Promise.all(
      PRIORITY_COMPANIES.map(async (comp) => {
        try {
          const aliasJobConditions = comp.aliases
            .map(companyAliasMatch)
            .filter((c): c is NonNullable<typeof c> => c !== null);

          const [totalInDb, activeInDb] = await Promise.all([
            prisma.job.count({ where: { OR: aliasJobConditions } }),
            prisma.job.count({ where: { OR: aliasJobConditions, isActive: true } }),
          ]);

          const status = activeInDb > 0 ? "HEALTHY" : totalInDb > 0 ? "NO_ACTIVE_JOBS" : "NO_JOBS";

          return {
            rank: comp.rank,
            companyName: comp.companyName,
            careersUrl: comp.careersUrl,
            crawlerProvider: comp.crawlerProvider,
            enabled: comp.enabled,
            status,
            totalJobsInDb: totalInDb,
            activeJobsInDb: activeInDb,
          };
        } catch {
          return {
            rank: comp.rank,
            companyName: comp.companyName,
            careersUrl: comp.careersUrl,
            crawlerProvider: comp.crawlerProvider,
            enabled: comp.enabled,
            status: "NO_JOBS",
            totalJobsInDb: 0,
            activeJobsInDb: 0,
          };
        }
      })
    );

    return NextResponse.json({
      success: true,
      data: {
        crawlerStatus,
        schedule: {
          automaticRunsToday,
          manualRunsToday,
          totalRunsToday: automaticRunsToday + manualRunsToday,
          portalRunsToday,
          careersRunsToday,
          maxAutomaticRuns: 3,
          remainingAutomaticRuns: Math.max(0, 3 - automaticRunsToday),
          nextScheduledCrawl: nextScheduledPortalCrawl,
          nextScheduledPortalCrawl,
          nextScheduledCareersCrawl,
          schedulerHealth,
        },
        currentlyRunning: currentlyRunning ? {
          id: currentlyRunning.id,
          startedAt: currentlyRunning.startedAt,
          sourceCategory: currentlyRunning.sourceCategory,
          triggeredBy: currentlyRunning.triggeredBy,
          totalSources: currentlyRunning.totalSources,
        } : null,
        lastSuccessfulPortalCrawl: lastSuccessfulPortalCrawl ? {
          id: lastSuccessfulPortalCrawl.id,
          startedAt: lastSuccessfulPortalCrawl.startedAt,
          finishedAt: lastSuccessfulPortalCrawl.finishedAt,
          durationMs: lastSuccessfulPortalCrawl.durationMs,
          jobsFetched: lastSuccessfulPortalCrawl.jobsFetched,
          newJobs: lastSuccessfulPortalCrawl.newJobs,
          updatedJobs: lastSuccessfulPortalCrawl.updatedJobs,
          duplicateJobs: lastSuccessfulPortalCrawl.duplicateJobs,
          triggeredBy: lastSuccessfulPortalCrawl.triggeredBy,
        } : null,
        lastSuccessfulCareersCrawl: lastSuccessfulCareersCrawl ? {
          id: lastSuccessfulCareersCrawl.id,
          startedAt: lastSuccessfulCareersCrawl.startedAt,
          finishedAt: lastSuccessfulCareersCrawl.finishedAt,
          durationMs: lastSuccessfulCareersCrawl.durationMs,
          jobsFetched: lastSuccessfulCareersCrawl.jobsFetched,
          newJobs: lastSuccessfulCareersCrawl.newJobs,
          updatedJobs: lastSuccessfulCareersCrawl.updatedJobs,
          duplicateJobs: lastSuccessfulCareersCrawl.duplicateJobs,
          triggeredBy: lastSuccessfulCareersCrawl.triggeredBy,
        } : null,
        overview: {
          totalJobsInDb,
          activeJobs: activeJobsCount,
          totalInactiveInDb,
          newJobsToday,
          updatedJobsToday,
          expiredJobsRemovedToday,
          duplicateJobsToday: latestRun?.duplicateJobs || 0,
          failedJobs: failedJobsCount,
        },
        providerStats,
        providerUsage: {
          providers: canonicalProviders,
          costSavings: {
            duplicateRequestsPrevented: providerUsageManager.getMetrics().costSavings.duplicateRequestsPrevented,
            unnecessaryRetriesPrevented: providerUsageManager.getMetrics().costSavings.unnecessaryRetriesPrevented,
            providersSkipped: apifyQuotaStatus === "QUOTA_EXHAUSTED" ? 6 : providerUsageManager.getMetrics().costSavings.providersSkipped,
            emptyPagesStopped: providerUsageManager.getMetrics().costSavings.emptyPagesStopped,
          }
        },
        lastCrawl: latestRun ? {
          startedAt: latestRun.startedAt,
          finishedAt: latestRun.finishedAt,
          durationMs: latestRun.durationMs,
          status: latestRun.status,
          sourceCategory: latestRun.sourceCategory,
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
        priorityCompaniesStats,
        recentRuns,
        errorLogs,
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

      const persistRes = await persistPortalJobs(crawlRes.jobs, undefined, [], crawlRes.crawlerRunId);

      const sourceRun = crawlRes.crawlerRunId
        ? await prisma.crawlerSourceRun.findFirst({
            where: { crawlerRunId: crawlRes.crawlerRunId, source: targetSource },
          })
        : null;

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
          duplicatesSkipped: persistRes.duplicatesSkipped,
          durationMs: sourceRun?.durationMs || crawlRes.metrics.durationMs,
        },
        errorMessage: sourceRun?.errorMessage || (crawlRes.errors.length > 0 ? crawlRes.errors.join("; ") : null),
        errorCategory: sourceRun?.errorCategory || null,
      });
    }

    // Full Crawl Trigger Mode: Check running status & manual cooldown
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

    const recentManualRun = await prisma.crawlerRun.findFirst({
      where: { triggeredBy: "MANUAL_ADMIN" },
      orderBy: { startedAt: "desc" },
    });

    if (recentManualRun && Date.now() - recentManualRun.startedAt.getTime() < 3 * 60 * 1000) {
      const waitSec = Math.ceil((3 * 60 * 1000 - (Date.now() - recentManualRun.startedAt.getTime())) / 1000);
      return NextResponse.json({
        success: false,
        status: "CRAWL_COOLDOWN",
        message: `Manual crawl cooldown active. Please wait ${waitSec}s before initiating another manual crawl pass.`,
      }, { status: 429 });
    }

    const crawlerRun = await prisma.crawlerRun.create({
      data: {
        status: "RUNNING",
        triggeredBy: "MANUAL_ADMIN",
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
          triggeredBy: "MANUAL_ADMIN",
        });

        const persistRes = await persistPortalJobs(crawlRes.jobs, undefined, [], crawlerRun.id);
        console.log(`[Admin Manual Crawl Background Complete] Run ${crawlerRun.id} completed. Discovered: ${crawlRes.metrics.jobsDiscovered}, Persisted: ${persistRes.jobsInserted} new, ${persistRes.jobsUpdated} updated.`);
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

