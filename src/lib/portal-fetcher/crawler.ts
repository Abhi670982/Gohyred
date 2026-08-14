import { portalRegistry, JobPortalSource } from "./registry";
import { PortalUnifiedJob } from "./adapters/base-adapter";
import { parsePostedDate } from "../parse-posted-date";
import { expandSkillsToQueries } from "./utils/query-expansion";
import { prisma } from "../prisma";
import { buildCanonicalFingerprint } from "../job-identity";
import { getProviderChainForSource } from "./provider-chains";
import { classifyCrawlerError } from "./error-classifier";
import { JobProviderResult } from "./providers/job-provider.interface";

export interface CrawlOptions {
  portal?: JobPortalSource | "all";
  keywords?: string[];
  skills?: string[];
  location?: string;
  maxPages?: number;
  crawlFrom?: Date;
  crawlTo?: Date;
  experience?: string;
  remoteOnly?: boolean;
  triggeredBy?: string;
  crawlerRunId?: string;
}

function normalizeExperienceLevel(exp: string | undefined): "entry" | "mid" | "senior" | "lead" {
  if (!exp) return "mid";
  const lower = exp.toLowerCase();
  if (lower.includes("entry") || lower.includes("junior") || lower.includes("fresher")) return "entry";
  if (lower.includes("senior") || lower.includes("sr")) return "senior";
  if (lower.includes("lead") || lower.includes("principal")) return "lead";
  return "mid";
}

function classifyErrorCategory(errMsg: string, httpStatus?: number): string {
  const lower = (errMsg || "").toLowerCase();
  if (httpStatus === 404 || lower.includes("actor") || lower.includes("not found")) return "INVALID_ACTOR";
  if (httpStatus === 401 || httpStatus === 403 || lower.includes("unauthorized") || lower.includes("auth")) return "AUTHENTICATION_ERROR";
  if (httpStatus === 429 || lower.includes("rate limit") || lower.includes("too many")) return "RATE_LIMIT";
  if (lower.includes("timeout") || lower.includes("exceeded")) return "TIMEOUT";
  if (lower.includes("missing") || lower.includes("env") || lower.includes("config")) return "CONFIGURATION_ERROR";
  if (lower.includes("parse") || lower.includes("map") || lower.includes("json")) return "PARSER_ERROR";
  if (lower.includes("prisma") || lower.includes("database")) return "DATABASE_ERROR";
  if (httpStatus && httpStatus >= 400) return "HTTP_ERROR";
  return "UNKNOWN_ERROR";
}

async function withRetry<T>(fn: () => Promise<T>, retries = 2, delayMs = 1500): Promise<{ result?: T; retriesUsed: number; error?: any }> {
  let attempt = 0;
  while (true) {
    attempt++;
    try {
      const res = await fn();
      return { result: res, retriesUsed: attempt - 1 };
    } catch (err: any) {
      if (attempt > retries) return { error: err, retriesUsed: attempt - 1 };
      const backoff = delayMs * Math.pow(2, attempt - 1);
      await new Promise((r) => setTimeout(r, backoff));
    }
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Timeout exceeded")), ms);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timer);
  });
}

let isCrawlerRunningContext = false;

/**
 * Server-side security check ensuring external job APIs (Apify, Bright Data, SerpAPI)
 * can ONLY be executed inside an authorized active crawler run context.
 */
export function isAuthorizedCrawlerExecution(): boolean {
  return Boolean((globalThis as any).__isGohyredCrawlerRunning || isCrawlerRunningContext);
}

export function getTodayDateBounds(timeZone: string = "Asia/Kolkata"): { startOfDay: Date; endOfDay: Date; dateString: string } {
  const now = new Date();
  // Formatter for YYYY-MM-DD in target timezone
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const dateString = formatter.format(now); // "YYYY-MM-DD"

  const startOfDay = new Date(`${dateString}T00:00:00.000+05:30`);
  const endOfDay = new Date(`${dateString}T23:59:59.999+05:30`);

  return { startOfDay, endOfDay, dateString };
}

export async function crawlPortalJobs(options: CrawlOptions = {}) {
  const portalParam = options.portal || "all";
  const location = options.location || "India";
  const startPage = 1;
  const maxPagesLimit = options.maxPages || 3;
  
  // Normalize triggers:
  const rawTrigger = options.triggeredBy || "GH_ACTIONS_SCHEDULED";
  let triggeredBy = "GH_ACTIONS_SCHEDULED";
  if (rawTrigger === "MANUAL_ADMIN" || rawTrigger === "ADMIN_MANUAL") {
    triggeredBy = "ADMIN_MANUAL";
  } else if (rawTrigger === "GH_ACTIONS_MANUAL" || rawTrigger === "manual") {
    triggeredBy = "GH_ACTIONS_MANUAL";
  } else if (rawTrigger === "CAREERS_SCHEDULER") {
    triggeredBy = "CAREERS_SCHEDULER";
  } else if (rawTrigger === "SCHEDULER" || rawTrigger === "scheduled") {
    triggeredBy = "GH_ACTIONS_SCHEDULED";
  }
  const isAutomatic = triggeredBy === "GH_ACTIONS_SCHEDULED";

  const { startOfDay, endOfDay, dateString } = getTodayDateBounds();

  // 1. Recover Stale Locks (Running for more than 30 minutes)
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
      console.log(`[Stale Lock Recovery] Reclaimed ${ids.length} stale running crawl records.`);
    }
  } catch (err: any) {
    console.warn("[Stale Lock Recovery Warning] Failed to recover stale locks:", err.message);
  }

  const rawSkills = options.skills || [];
  let keywords: string[] = [];

  if (options.keywords && options.keywords.length > 0) {
    keywords = options.keywords;
  } else if (rawSkills.length > 0) {
    keywords = expandSkillsToQueries(rawSkills);
  } else {
    keywords = ["Software Engineer", "Full Stack Developer", "Frontend Engineer"];
  }

  const registeredPortals = portalRegistry.getRegisteredSources();
  const portalsToCrawl: JobPortalSource[] =
    portalParam === "all" ? registeredPortals : [portalParam];

  // 2. Resolve / Pre-create DB record for CrawlerRun BEFORE lock check
  let crawlerRunId = options.crawlerRunId || null;
  const runStartedAt = new Date();
  
  if (!crawlerRunId) {
    try {
      const dbRun = await prisma.crawlerRun.create({
        data: {
          startedAt: runStartedAt,
          status: "RUNNING",
          triggeredBy,
          totalSources: portalsToCrawl.length,
        }
      });
      crawlerRunId = dbRun.id;
    } catch (dbErr: any) {
      console.warn("[Crawler DB Warning] Could not record CrawlerRun start:", dbErr.message);
    }
  } else {
    try {
      await prisma.crawlerRun.update({
        where: { id: crawlerRunId },
        data: {
          startedAt: runStartedAt,
          totalSources: portalsToCrawl.length,
        }
      });
    } catch (dbErr: any) {
      console.warn("[Crawler DB Warning] Could not update pre-created CrawlerRun:", dbErr.message);
    }
  }

  // 3. Check Daily Automatic Limit
  if (isAutomatic) {
    let automaticRunsToday = 0;
    try {
      automaticRunsToday = await prisma.crawlerRun.count({
        where: {
          triggeredBy: "GH_ACTIONS_SCHEDULED",
          startedAt: { gte: startOfDay, lte: endOfDay },
          status: { in: ["SUCCESS", "PARTIAL_SUCCESS", "FAILED"] },
          id: crawlerRunId ? { not: crawlerRunId } : undefined
        }
      });
    } catch (err: any) {
      console.warn("[Crawler DB Warning] Could not count today's automatic runs:", err.message);
    }

    if (automaticRunsToday >= 3) {
      console.log(`[Daily Limit Enforced] Maximum 3 automatic crawler cycles reached for today (${dateString}: ${automaticRunsToday}/3). Aborting run.`);
      if (crawlerRunId) {
        await prisma.crawlerRun.update({
          where: { id: crawlerRunId },
          data: {
            status: "SKIPPED",
            finishedAt: new Date(),
            durationMs: 0,
          }
        }).catch(() => {});
      }
      return {
        crawlerRunId,
        jobs: [],
        dtoJobs: [],
        errors: ["DAILY_LIMIT_REACHED: The maximum of 3 automatic crawler runs for today has already been reached."],
        partial: false,
        timedOut: false,
        failedPortals: [],
        metrics: {
          totalPagesCrawled: 0,
          jobsDiscovered: 0,
          duplicatesSkipped: 0,
          failedRequests: 0,
          portalStats: {},
          successfulSources: 0,
          failedSources: 0,
          status: "DAILY_LIMIT_REACHED",
          durationMs: 0,
          automaticRunsToday,
          maxAutomaticRuns: 3,
        },
      };
    }
  }

  // 4. Prevent Concurrent Crawler Execution (Concurrency Lock - excluding self)
  try {
    const activeRunning = await prisma.crawlerRun.findFirst({
      where: {
        status: "RUNNING",
        id: crawlerRunId ? { not: crawlerRunId } : undefined
      }
    });
    if (activeRunning) {
      console.warn(`[Crawler Concurrency Lock] Crawl run ${activeRunning.id} is already in progress. Aborting duplicate request.`);
      if (crawlerRunId) {
        await prisma.crawlerRun.update({
          where: { id: crawlerRunId },
          data: {
            status: "SKIPPED",
            finishedAt: new Date(),
            durationMs: 0,
          }
        }).catch(() => {});
      }
      return {
        crawlerRunId,
        jobs: [],
        dtoJobs: [],
        errors: ["ALREADY_RUNNING: A crawler pass is currently in progress."],
        partial: false,
        timedOut: false,
        failedPortals: [],
        metrics: {
          totalPagesCrawled: 0,
          jobsDiscovered: 0,
          duplicatesSkipped: 0,
          failedRequests: 0,
          portalStats: {},
          successfulSources: 0,
          failedSources: 0,
          status: "ALREADY_RUNNING",
          durationMs: 0,
        },
      };
    }
  } catch (lockErr: any) {
    console.warn("[Crawler Lock Warning] Could not verify running crawl lock:", lockErr.message);
  }

  // Set authorized execution context flag for the duration of this crawl
  isCrawlerRunningContext = true;
  (globalThis as any).__isGohyredCrawlerRunning = true;

  try {
    const errors: string[] = [];
    const allRawJobs: { source: JobPortalSource; raw: any }[] = [];
    const failedPortals: string[] = [];
    let partial = false;
    const timedOut = false;

    let totalPagesCrawled = 0;
    let failedRequests = 0;
    const portalStats: Record<string, { pagesCrawled: number; jobsFetched: number; status: string }> = {};

    const sourceRunRecords: Array<{
      source: string;
      status: string;
      providerUsed?: string;
      fallbackLevel?: number;
      durationMs: number;
      rawJobs: number;
      validJobs: number;
      rejectedJobs: number;
      errorCategory?: string;
      errorMessage?: string;
      retryCount: number;
    }> = [];

    // Intra-crawl request deduplication map (provider:source:keyword:page)
    const requestedTuples = new Set<string>();
    // Run-level Circuit Breaker map (providers disabled for remaining sources in current run)
    const runDisabledProviders = new Set<string>();

    const executeSinglePortal = async (portal: JobPortalSource) => {
      portalStats[portal] = { pagesCrawled: 0, jobsFetched: 0, status: "pending" };
      const sourceStartedAt = new Date();

      const chain = getProviderChainForSource(portal);
      let providerUsed = "None";
      let fallbackLevel = 0;
      let rawPortalJobs: any[] = [];
      let sourceSuccess = false;
      let lastProviderError: string | null = null;
      let lastErrorCategory: string | null = null;
      let totalRetriesUsed = 0;

      let sourceRunId: string | null = null;
      if (crawlerRunId) {
        try {
          const sr = await prisma.crawlerSourceRun.create({
            data: {
              crawlerRunId,
              source: portal,
              status: "RUNNING",
              startedAt: sourceStartedAt,
              provider: chain[0]?.name || "Direct",
            }
          });
          sourceRunId = sr.id;
        } catch (err: any) {
          console.warn(`[Crawler DB Warning] Could not record CrawlerSourceRun for ${portal}:`, err.message);
        }
      }

      // Execute Ordered Provider Priority Chain
      for (let pIdx = 0; pIdx < chain.length; pIdx++) {
        const provider = chain[pIdx];

        if (runDisabledProviders.has(provider.name)) {
          console.log(`[Circuit Breaker] Skipping provider ${provider.name} for ${portal} (Disabled for current crawl pass)`);
          continue;
        }

        console.log(`[Multi-Provider Fallback] ${portal} -> Provider #${pIdx + 1}: ${provider.name}...`);
        const providerAttemptJobs: any[] = [];
        let providerError: string | null = null;
        let providerErrCat: string | null = null;

        for (const currentKeyword of keywords) {
          let currentPage = startPage;
          let hasMore = true;

          while (currentPage <= maxPagesLimit && hasMore) {
            const reqKey = `${provider.name}:${portal}:${currentKeyword.toLowerCase()}:${currentPage}`;
            if (requestedTuples.has(reqKey)) {
              console.log(`[Deduplication] Skipping duplicate fetch tuple: ${reqKey}`);
              currentPage++;
              continue;
            }
            requestedTuples.add(reqKey);

            try {
              const res: JobProviderResult = await provider.fetchJobs({
                source: portal,
                keywords: [currentKeyword],
                location,
                page: currentPage,
              });

              totalRetriesUsed += res.retryCount;
              totalPagesCrawled++;
              portalStats[portal].pagesCrawled++;

              if (res.status === "SUCCESS" && res.jobs && res.jobs.length > 0) {
                providerAttemptJobs.push(...res.jobs);
                console.log(`[Multi-Provider] ${portal} [${provider.name}] page ${currentPage}: fetched ${res.jobs.length} jobs`);
                currentPage++;
              } else if (res.status === "NO_DATA") {
                hasMore = false;
                break;
              } else {
                providerError = res.error || "Provider failed";
                providerErrCat = res.errorCategory || "UNKNOWN_ERROR";
                hasMore = false;
                break;
              }
            } catch (err: any) {
              failedRequests++;
              const classified = classifyCrawlerError(err);
              providerError = classified.message;
              providerErrCat = classified.category;
              hasMore = false;
              break;
            }
          }
        }

        if (providerAttemptJobs.length > 0) {
          rawPortalJobs = providerAttemptJobs;
          sourceSuccess = true;
          providerUsed = provider.name;
          fallbackLevel = pIdx + 1;
          console.log(`[Multi-Provider Success] ${portal} succeeded via Provider #${fallbackLevel} (${provider.name}) with ${rawPortalJobs.length} jobs.`);
          break; // Stop provider chain loop on success!
        } else {
          lastProviderError = providerError || `Provider ${provider.name} returned 0 jobs`;
          lastErrorCategory = providerErrCat || "NO_DATA";

          if (providerErrCat === "ACCOUNT_LIMIT" || providerErrCat === "AUTH_ERROR") {
            console.warn(`[Circuit Breaker Triggered] Disabling provider ${provider.name} for remaining sources in run (Reason: ${providerErrCat}).`);
            runDisabledProviders.add(provider.name);
          }

          console.warn(`[Multi-Provider Fallback Triggered] ${portal} Provider #${pIdx + 1} (${provider.name}) failed: ${lastProviderError}. Falling back to Provider #${pIdx + 2}...`);
        }
      }

      const sourceFinishedAt = new Date();
      const sourceDurationMs = sourceFinishedAt.getTime() - sourceStartedAt.getTime();

      if (sourceSuccess) {
        portalStats[portal].status = "success";
        portalStats[portal].jobsFetched = rawPortalJobs.length;

        if (sourceRunId) {
          try {
            await prisma.crawlerSourceRun.update({
              where: { id: sourceRunId },
              data: {
                status: "SUCCESS",
                finishedAt: sourceFinishedAt,
                durationMs: sourceDurationMs,
                rawJobs: rawPortalJobs.length,
                validJobs: rawPortalJobs.length,
                rejectedJobs: 0,
                retryCount: totalRetriesUsed,
                provider: providerUsed,
                lastSuccessfulAt: sourceFinishedAt,
              }
            });
          } catch (dbErr: any) {
            console.warn("[Crawler DB Warning] Update source run failed:", dbErr.message);
          }
        }

        sourceRunRecords.push({
          source: portal,
          status: "SUCCESS",
          providerUsed,
          fallbackLevel,
          durationMs: sourceDurationMs,
          rawJobs: rawPortalJobs.length,
          validJobs: rawPortalJobs.length,
          rejectedJobs: 0,
          retryCount: totalRetriesUsed,
        });

        return { portal, rawJobs: rawPortalJobs, status: "success" as const, providerUsed, fallbackLevel };
      } else {
        failedRequests++;
        const errMsg = lastProviderError || "All providers in fallback chain failed";
        console.warn(`[Source Failure Isolated] All providers failed for ${portal}: ${errMsg}`);
        errors.push(`${portal}: ${errMsg}`);
        failedPortals.push(portal);
        portalStats[portal].status = "failed";

        if (sourceRunId) {
          try {
            await prisma.crawlerSourceRun.update({
              where: { id: sourceRunId },
              data: {
                status: "FAILED",
                finishedAt: sourceFinishedAt,
                durationMs: sourceDurationMs,
                errorMessage: errMsg,
                errorCategory: lastErrorCategory || "HTTP_ERROR",
                retryCount: totalRetriesUsed,
                provider: providerUsed,
              }
            });
          } catch (dbErr: any) {
            console.warn("[Crawler DB Warning] Update failed source run:", dbErr.message);
          }
        }

        sourceRunRecords.push({
          source: portal,
          status: "FAILED",
          providerUsed: "All Failed",
          fallbackLevel: chain.length,
          durationMs: sourceDurationMs,
          rawJobs: 0,
          validJobs: 0,
          rejectedJobs: 0,
          errorCategory: lastErrorCategory || "HTTP_ERROR",
          errorMessage: errMsg,
          retryCount: totalRetriesUsed,
        });

        return { portal, rawJobs: [], status: "failed" as const, error: errMsg, providerUsed: "All Failed", fallbackLevel: chain.length };
      }
    };

    for (const portal of portalsToCrawl) {
      try {
        const data = await executeSinglePortal(portal);
        if (data.status === "success") {
          for (const r of data.rawJobs) {
            allRawJobs.push({ source: data.portal, raw: r });
          }
        } else {
          partial = true;
        }
      } catch (err: any) {
        partial = true;
        console.error(`[Crawler Single Portal Error] ${portal} execution failed:`, err.message || err);
      }
    }

    // Normalize, deduplicate, score, and filter
    const unifiedJobs: PortalUnifiedJob[] = [];
    const seenHashes = new Set<string>();
    let duplicatesSkipped = 0;

    for (const jobWrap of allRawJobs) {
      try {
        const adapter = portalRegistry.getAdapter(jobWrap.source);
        
        const unified = adapter.mapToUnified(jobWrap.raw);
        if (!unified || !unified.title || !unified.company) continue;

        unified.experience = normalizeExperienceLevel(unified.experience as any);

        let isDateless = true;
        let keepJob = true;

        if (unified.postedDate) {
          const parsedDate = parsePostedDate(String(unified.postedDate));
          let resolvedDate: Date | null = null;

          if (parsedDate) {
            resolvedDate = parsedDate.timestamp;
          } else {
            const d = new Date(unified.postedDate as any);
            if (!isNaN(d.getTime())) resolvedDate = d;
          }

          if (resolvedDate) {
            isDateless = false;
            if (options.crawlFrom && resolvedDate < options.crawlFrom) {
              keepJob = false;
            }
            if (options.crawlTo && resolvedDate > options.crawlTo) {
              keepJob = false;
            }

            unified.postedDate = resolvedDate.toISOString() as any;
          }
        }

        unified.isDateless = isDateless;
        if (!keepJob) continue;

        // Canonical fingerprint dedup — the SAME posting from different
        // providers (LinkedIn vs company ATS vs aggregator) collapses to one
        // card within this run. Old source+URL hashing let duplicates through.
        const fingerprint = buildCanonicalFingerprint({
          company: unified.company,
          title: unified.title,
          location: unified.location,
          employmentType: unified.employmentType,
        });

        if (seenHashes.has(fingerprint)) {
          duplicatesSkipped++;
          continue;
        }
        seenHashes.add(fingerprint);

        unifiedJobs.push(unified);
      } catch (mapErr: any) {
        console.warn(`[Crawler Map Error]: ${mapErr.message}`);
      }
    }

    console.log(`[Crawler] Deep Crawl Summary: ${unifiedJobs.length} jobs ready (${allRawJobs.length} raw jobs across ${totalPagesCrawled} pages)`);

    const runFinishedAt = new Date();
    const runDurationMs = runFinishedAt.getTime() - runStartedAt.getTime();
    const successfulCount = sourceRunRecords.filter(r => r.status === "SUCCESS").length;
    const failedCount = sourceRunRecords.filter(r => r.status === "FAILED").length;
    const runStatus = failedCount === 0 ? "SUCCESS" : (successfulCount > 0 ? "PARTIAL_SUCCESS" : "FAILED");

    // Update CrawlerRun DB record if crawlerRunId exists
    if (crawlerRunId) {
      try {
        await prisma.crawlerRun.update({
          where: { id: crawlerRunId },
          data: {
            finishedAt: runFinishedAt,
            durationMs: runDurationMs,
            status: runStatus,
            successfulSources: successfulCount,
            failedSources: failedCount,
            jobsFetched: allRawJobs.length,
            duplicateJobs: duplicatesSkipped,
            errorCount: errors.length,
          }
        });
      } catch (dbErr: any) {
        console.warn("[Crawler DB Warning] Could not finalize CrawlerRun:", dbErr.message);
      }
    }

    return {
      crawlerRunId,
      jobs: unifiedJobs,
      dtoJobs: unifiedJobs,
      errors,
      partial,
      timedOut,
      failedPortals,
      metrics: {
        totalPagesCrawled,
        jobsDiscovered: allRawJobs.length,
        duplicatesSkipped,
        failedRequests,
        portalStats,
        successfulSources: successfulCount,
        failedSources: failedCount,
        status: runStatus,
        durationMs: runDurationMs,
      },
    };
  } finally {
    // Reset authorized execution context flag
    isCrawlerRunningContext = false;
    (globalThis as any).__isGohyredCrawlerRunning = false;
  }
}
