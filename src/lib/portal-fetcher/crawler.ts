import { portalRegistry, JobPortalSource } from "./registry";
import { PortalUnifiedJob } from "./adapters/base-adapter";
import { parsePostedDateStrict } from "../parse-posted-date";
import { expandSkillsToQueries } from "./utils/query-expansion";
import { prisma } from "../prisma";
import { buildCanonicalFingerprint, buildSourceJobKey } from "../job-identity";
import { getProviderChainForSource } from "./provider-chains";
import { classifyCrawlerError } from "./error-classifier";
import { JobProviderResult } from "./providers/job-provider.interface";
import { persistPortalJobs, PersistMetrics } from "../portal-jobs-persist";
import {
  getCrawlerCheckpoint,
  saveCrawlerCheckpoint,
  computeCrawlWindowStart,
  DEFAULT_CRAWL_WINDOW_DAYS,
} from "../crawler-checkpoint";
import { reconcileSourceJobs } from "../job-reconciliation";
import type { CrawlerRunFinalizer } from "../crawler-orchestrator/run-finalizer";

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
  /** Lookback window (days) for incremental crawling. Older listings stop pagination. */
  crawlWindowDays?: number;
  /** Set to false to disable source reconciliation (marking closed jobs). */
  reconcile?: boolean;
  userId?: string;
  /**
   * Run-level finalizer (orchestrator only). Defers expiry + the single
   * jobs-cache bump to the whole run instead of this per-source crawl.
   */
  finalizer?: CrawlerRunFinalizer | null;
}

export interface PerSourceCrawlResult {
  portal: JobPortalSource;
  status: "success" | "failed";
  providerUsed: string;
  fallbackLevel: number;
  pagesFetched: number;
  pagesSkipped: number;
  providerRequests: number;
  jobsDiscovered: number;
  newestPostingDate: Date | null;
  oldestPostingDate: Date | null;
  crawlWindowStart: Date;
  persist: PersistMetrics;
  closedJobs: number;
  error?: string;
}

function normalizeExperienceLevel(exp: string | undefined): "entry" | "mid" | "senior" | "lead" {
  if (!exp) return "mid";
  const lower = exp.toLowerCase();
  if (lower.includes("entry") || lower.includes("junior") || lower.includes("fresher")) return "entry";
  if (lower.includes("senior") || lower.includes("sr")) return "senior";
  if (lower.includes("lead") || lower.includes("principal")) return "lead";
  return "mid";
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
  const location = options.location || "Worldwide";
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
    keywords = ["Developer", "Manager", "Designer", "Sales", "Marketing", "HR", "Operations", "Finance", "Executive", "Intern", "Internship"];
  }

  // Consolidate keywords into a single Boolean OR query to minimize API calls
  if (keywords.length > 1) {
    keywords = [keywords.join(" OR ")];
  }

  const registeredPortals = portalRegistry.getRegisteredSources().filter(
    (p) => p !== "jooble" && p !== "adzuna" && p !== "himalayas" && p !== "glassdoor"
  ) as JobPortalSource[];
  let portalsToCrawl: JobPortalSource[] = [];

  if (portalParam === "all") {
    try {
      const lastRun = await prisma.crawlerSourceRun.findFirst({
        where: {
          source: { in: registeredPortals },
          finishedAt: { not: null }
        },
        orderBy: { finishedAt: "desc" },
        select: { source: true }
      });

      if (lastRun && lastRun.source) {
        const lastIndex = registeredPortals.indexOf(lastRun.source as JobPortalSource);
        const nextIndex = (lastIndex + 1) % registeredPortals.length;
        portalsToCrawl = [registeredPortals[nextIndex]];
        console.log(`[Crawler Rotation] Last attempted crawled source: "${lastRun.source}". Next source in rotation cycle: "${portalsToCrawl[0]}".`);
      } else {
        portalsToCrawl = [registeredPortals[0]];
        console.log(`[Crawler Rotation] No previous source run history found. Starting cycle with: "${portalsToCrawl[0]}".`);
      }
    } catch (err: any) {
      console.warn(`[Crawler Rotation Warning] Failed to determine next source, defaulting to all:`, err.message);
      portalsToCrawl = registeredPortals;
    }
  } else {
    portalsToCrawl = [portalParam];
  }

  // Always run general aggregator APIs alongside portal crawl runs
  if (portalParam === "all") {
    portalsToCrawl = [...portalsToCrawl, "jooble", "adzuna", "himalayas"];
  }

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
        perSource: [],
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
        perSource: [],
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
    const allUnifiedJobs: PortalUnifiedJob[] = [];
    const failedPortals: string[] = [];
    let partial = false;
    const timedOut = false;

    let totalPagesCrawled = 0;
    let failedRequests = 0;
    let totalProviderRequests = 0;
    const portalStats: Record<string, { pagesCrawled: number; pagesSkipped: number; jobsFetched: number; status: string; providerRequests: number }> = {};
    const perSourceResults: PerSourceCrawlResult[] = [];

    // Run-level Circuit Breaker map (providers disabled for remaining sources in current run)
    const runDisabledProviders = new Set<string>();

    const executeSinglePortal = async (portal: JobPortalSource) => {
      portalStats[portal] = { pagesCrawled: 0, pagesSkipped: 0, jobsFetched: 0, status: "pending", providerRequests: 0 };
      const sourceStartedAt = new Date();

      // ── INCREMENTAL CHECKPOINT + CRAWL WINDOW ──────────────────────────────
      const checkpoint = await getCrawlerCheckpoint(portal);
      const crawlWindowStart = computeCrawlWindowStart(checkpoint, options.crawlWindowDays ?? DEFAULT_CRAWL_WINDOW_DAYS);

      const chain = getProviderChainForSource(portal);
      let providerUsed = "None";
      let fallbackLevel = 0;
      let rawPortalJobs: any[] = [];
      const unifiedPortalJobs: PortalUnifiedJob[] = [];
      let sourceSuccess = false;
      let lastProviderError: string | null = null;
      let lastErrorCategory: string | null = null;
      let totalRetriesUsed = 0;
      let sourceProviderRequests = 0;
      let pagesFetched = 0;
      let pagesSkipped = 0;
      let newestSeenDate: Date | null = null;
      let oldestSeenDate: Date | null = null;
      const seenSourceJobKeys = new Set<string>();
      const inRunFingerprints = new Set<string>();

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

      const adapter = portalRegistry.getAdapter(portal);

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

        // Parallelize keyword scraping: execute keyword queries concurrently to minimize latency
        const keywordScrapes = keywords.map(async (currentKeyword) => {
          const keywordAttemptJobs: any[] = [];
          let currentPage = startPage;
          let hasMore = true;
          let kwError: string | null = null;
          let kwErrCat: string | null = null;

          while (currentPage <= maxPagesLimit && hasMore) {
            try {
              sourceProviderRequests++;
              const res: JobProviderResult = await provider.fetchJobs({
                source: portal,
                keywords: [currentKeyword],
                location,
                page: currentPage,
              });

              totalRetriesUsed += res.retryCount;
              totalPagesCrawled++;
              pagesFetched++;
              portalStats[portal].pagesCrawled++;
              portalStats[portal].providerRequests += res.requestCount || 1;

              if (res.status === "SUCCESS" && res.jobs && res.jobs.length > 0) {
                // Map + date-scan this page: newest-first pagination stops as
                // soon as the page's NEWEST posting is older than the window.
                const pageUnified: PortalUnifiedJob[] = [];
                let pageNewest: Date | null = null;

                for (const raw of res.jobs) {
                  try {
                    const unified = adapter.mapToUnified(raw);
                    if (!unified || !unified.title || !unified.company) continue;

                    let resolvedDate: Date | null = null;
                    if (unified.postedDate || unified.postedAtISO) {
                      resolvedDate = parsePostedDateStrict(String(unified.postedDate || unified.postedAtISO));
                      if (resolvedDate) {
                        unified.postedDate = resolvedDate.toISOString() as any;
                        unified.postedAtISO = resolvedDate.toISOString();
                        unified.isDateless = false;
                      }
                    }
                    if (resolvedDate && (!pageNewest || resolvedDate > pageNewest)) {
                      pageNewest = resolvedDate;
                    }

                    pageUnified.push(unified);
                  } catch (mapErr: any) {
                    console.warn(`[Crawler Map Error] ${portal}: ${mapErr.message}`);
                  }
                }

                // Smart Incremental Stop: If >= 75% of the jobs on the current page already exist and are active in the DB, stop pagination
                const jobKeys = pageUnified.map((u) => buildSourceJobKey(portal, u.sourceId)).filter(Boolean) as string[];
                const fingerprints = pageUnified.map((u) => {
                  return buildCanonicalFingerprint({
                    company: u.company,
                    title: u.title,
                    location: u.location,
                    employmentType: u.employmentType,
                  });
                }).filter(Boolean);

                try {
                  const existingCount = await prisma.job.count({
                    where: {
                      OR: [
                        { sourceJobKey: { in: jobKeys } },
                        { fingerprint: { in: fingerprints } }
                      ],
                      isActive: true
                    }
                  });

                  const duplicateRatio = pageUnified.length > 0 ? existingCount / pageUnified.length : 0;
                  console.log(`[Smart Incremental Stop Check] Portal: ${portal}, Page: ${currentPage}, Duplicate/Existing ratio: ${(duplicateRatio * 100).toFixed(1)}% (${existingCount}/${pageUnified.length} jobs)`);
                  
                  if (pageUnified.length >= 5 && duplicateRatio >= 0.75) {
                    console.log(`[Smart Incremental Stop Triggered] Stopping pagination for ${portal} since duplicate/existing ratio is >= 75%.`);
                    hasMore = false;
                  }
                } catch (dbErr: any) {
                  console.warn(`[Smart Incremental Stop Warning] Failed to check duplicates count:`, dbErr.message);
                }

                // STOP CONDITION: the newest posting on this page is already
                // older than the crawl window → nothing newer remains ahead.
                if (pageNewest && pageNewest.getTime() < crawlWindowStart.getTime()) {
                  pagesSkipped += Math.max(0, maxPagesLimit - currentPage);
                  console.log(
                    `[Incremental Stop] ${portal} [${provider.name}] page ${currentPage}: newest posting (${pageNewest.toISOString()}) older than window (${crawlWindowStart.toISOString()}). Stopping pagination.`
                  );
                  hasMore = false;
                }

                keywordAttemptJobs.push(...pageUnified);
                console.log(`[Multi-Provider] ${portal} [${provider.name}] page ${currentPage} (${currentKeyword}): fetched ${res.jobs.length} jobs`);
                currentPage++;
              } else if (res.status === "NO_DATA") {
                hasMore = false;
                break;
              } else {
                kwError = res.error || "Provider failed";
                kwErrCat = res.errorCategory || "UNKNOWN_ERROR";
                hasMore = false;
                break;
              }
            } catch (err: any) {
              failedRequests++;
              const classified = classifyCrawlerError(err);
              kwError = classified.message;
              kwErrCat = classified.category;
              hasMore = false;
              break;
            }
          }

          return { jobs: keywordAttemptJobs, error: kwError, errorCategory: kwErrCat };
        });

        const scrapeResults = await Promise.all(keywordScrapes);

        for (const res of scrapeResults) {
          if (res.jobs.length > 0) {
            providerAttemptJobs.push(...res.jobs);
          }
          if (res.error) {
            providerError = res.error;
            providerErrCat = res.errorCategory;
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

      // Normalize experience + compute identity keys + in-run dedup per source
      for (const unified of rawPortalJobs) {
        unified.experience = normalizeExperienceLevel(unified.experience as any);

        if (options.crawlFrom && unified.postedDate) {
          const d = new Date(unified.postedDate);
          if (!isNaN(d.getTime()) && d < options.crawlFrom) continue;
        }
        if (options.crawlTo && unified.postedDate) {
          const d = new Date(unified.postedDate);
          if (!isNaN(d.getTime()) && d > options.crawlTo) continue;
        }

        const fingerprint = buildCanonicalFingerprint({
          company: unified.company,
          title: unified.title,
          location: unified.location,
          employmentType: unified.employmentType,
        });

        if (inRunFingerprints.has(fingerprint)) {
          continue;
        }
        inRunFingerprints.add(fingerprint);

        if (unified.postedDate) {
          const d = new Date(unified.postedDate);
          if (!isNaN(d.getTime())) {
            if (!newestSeenDate || d > newestSeenDate) newestSeenDate = d;
            if (!oldestSeenDate || d < oldestSeenDate) oldestSeenDate = d;
          }
        }

        const sourceKey = buildSourceJobKey(portal, unified.sourceId);
        if (sourceKey) seenSourceJobKeys.add(sourceKey);

        unifiedPortalJobs.push(unified);
      }

      const sourceFinishedAt = new Date();
      const sourceDurationMs = sourceFinishedAt.getTime() - sourceStartedAt.getTime();

      if (sourceSuccess) {
        portalStats[portal].status = "success";
        portalStats[portal].jobsFetched = unifiedPortalJobs.length;

        // ── IDENTITY-AWARE PERSIST (skip known+unchanged; upsert new/changed) ──
        const persist = await persistPortalJobs(
          unifiedPortalJobs,
          options.userId,
          options.skills || [],
          crawlerRunId,
          options.finalizer
        );

        // ── SOURCE RECONCILIATION: mark jobs the source no longer lists ─────
        let closedJobs = 0;
        if (options.reconcile !== false) {
          closedJobs = await reconcileSourceJobs(portal, seenSourceJobKeys, crawlWindowStart, sourceStartedAt);
        }

        // ── SAVE CHECKPOINT (incremental watermark) ─────────────────────────
        await saveCrawlerCheckpoint(portal, {
          source: portal,
          lastSuccessfulCrawlAt: new Date(),
          lastAttemptedCrawlAt: new Date(),
          lastRunStatus: "SUCCESS",
          lastError: null,
          lastErrorCategory: null,
          newestPostingDate: newestSeenDate,
          oldestProcessedDate: oldestSeenDate,
          lastCrawlWindowStart: crawlWindowStart,
          jobsDiscovered: persist.jobsDiscovered,
          jobsNew: persist.jobsInserted,
          jobsUpdated: persist.jobsUpdated,
          jobsSkippedKnown: persist.jobsSkippedKnown,
          duplicatesSkipped: persist.duplicatesSkipped,
          jobsExpired: persist.expiredJobsDeactivated,
          jobsClosed: closedJobs,
          jobsFailed: 0,
          detailPagesFetched: pagesFetched,
          detailPagesSkipped: pagesSkipped,
          providerRequests: sourceProviderRequests,
          lastRunDurationMs: sourceDurationMs,
        });

        if (sourceRunId) {
          try {
            await prisma.crawlerSourceRun.update({
              where: { id: sourceRunId },
              data: {
                status: "SUCCESS",
                finishedAt: sourceFinishedAt,
                durationMs: sourceDurationMs,
                rawJobs: unifiedPortalJobs.length,
                validJobs: persist.jobsInserted + persist.jobsUpdated,
                newJobs: persist.jobsInserted,
                updatedJobs: persist.jobsUpdated,
                duplicateJobs: persist.duplicatesSkipped,
                skippedKnownJobs: persist.jobsSkippedKnown,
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

        allUnifiedJobs.push(...unifiedPortalJobs);
        totalProviderRequests += sourceProviderRequests;

        const result: PerSourceCrawlResult = {
          portal,
          status: "success",
          providerUsed,
          fallbackLevel,
          pagesFetched,
          pagesSkipped,
          providerRequests: sourceProviderRequests,
          jobsDiscovered: persist.jobsDiscovered,
          newestPostingDate: newestSeenDate,
          oldestPostingDate: oldestSeenDate,
          crawlWindowStart,
          persist,
          closedJobs,
        };
        perSourceResults.push(result);

        console.log(
          `[Crawler] ${portal}: Discovered ${persist.jobsDiscovered} | New ${persist.jobsInserted} | Updated ${persist.jobsUpdated} | Known-skipped ${persist.jobsSkippedKnown} | Duplicates ${persist.duplicatesSkipped} | Closed ${closedJobs}`
        );

        return result;
      } else {
        failedRequests++;
        const errMsg = lastProviderError || "All providers in fallback chain failed";
        console.warn(`[Source Failure Isolated] All providers failed for ${portal}: ${errMsg}`);
        errors.push(`${portal}: ${errMsg}`);
        failedPortals.push(portal);
        portalStats[portal].status = "failed";
        portalStats[portal].providerRequests += sourceProviderRequests;

        await saveCrawlerCheckpoint(portal, {
          source: portal,
          lastAttemptedCrawlAt: new Date(),
          lastRunStatus: "FAILED",
          lastError: errMsg,
          lastErrorCategory: lastErrorCategory || "HTTP_ERROR",
          jobsFailed: 1,
          providerRequests: sourceProviderRequests,
          lastRunDurationMs: sourceDurationMs,
        });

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

        const result: PerSourceCrawlResult = {
          portal,
          status: "failed",
          providerUsed: "All Failed",
          fallbackLevel: chain.length,
          pagesFetched,
          pagesSkipped,
          providerRequests: sourceProviderRequests,
          jobsDiscovered: 0,
          newestPostingDate: null,
          oldestPostingDate: null,
          crawlWindowStart,
          persist: {
            jobsDiscovered: 0, jobsInserted: 0, jobsUpdated: 0, jobsSkippedKnown: 0,
            duplicatesSkipped: 0, expiredJobsDeactivated: 0, datelessJobs: 0, jobsRejectedStale: 0,
          },
          closedJobs: 0,
          error: errMsg,
        };
        perSourceResults.push(result);
        return result;
      }
    };

    for (const portal of portalsToCrawl) {
      try {
        const data = await executeSinglePortal(portal);
        if (data.status === "failed") {
          partial = true;
        }
      } catch (err: any) {
        partial = true;
        console.error(`[Crawler Single Portal Error] ${portal} execution failed:`, err.message || err);
      }
    }

    // ── CACHE INVALIDATION (single logical bump for the WHOLE run) ─────────
    // Portal jobs are persisted per-source inside the loop above, but the
    // version bump is deferred to here so the entire multi-source run produces
    // exactly ONE global jobs:version increment — never one per provider/source.
    // No-op when nothing was actually written/closed this run.
    let runMutatedJobs = false;
    const mutatedPortals = new Set<string>();
    for (const r of perSourceResults) {
      const mutated =
        (r.persist?.jobsInserted || 0) > 0 ||
        (r.persist?.jobsUpdated || 0) > 0 ||
        (r.persist?.expiredJobsDeactivated || 0) > 0 ||
        (r.closedJobs || 0) > 0;
      if (mutated) {
        runMutatedJobs = true;
        mutatedPortals.add(r.portal);
      }
    }
    if (runMutatedJobs && options.finalizer) {
      // Defer to the run-level finalizer: it performs ONE cache bump (plus
      // changed-jobs enrichment + count refresh) after ALL pipelines finish.
      for (const portal of mutatedPortals) options.finalizer.markPortalMutated(portal);
      options.finalizer.markReconciliationClosed(
        perSourceResults.reduce((s, r) => s + (r.closedJobs || 0), 0)
      );
    } else if (runMutatedJobs) {
      try {
        const { invalidateJobsCacheAfterMutation } = await import("../jobs-cache");
        await invalidateJobsCacheAfterMutation({ portals: true, portalSources: Array.from(mutatedPortals) });
        console.log(`[Crawler] Bumped cache versions after ${portalsToCrawl.length} source(s) with mutations: ${Array.from(mutatedPortals).join(", ")}`);
      } catch (vErr: any) {
        console.warn(`[Crawler] Failed bumping cache versions for portal run:`, vErr.message);
      }
    }

    console.log(`[Crawler] Run summary: ${allUnifiedJobs.length} unique jobs across ${portalsToCrawl.length} sources (${totalPagesCrawled} pages)`);

    const runFinishedAt = new Date();
    const runDurationMs = runFinishedAt.getTime() - runStartedAt.getTime();
    const successfulCount = perSourceResults.filter(r => r.status === "success").length;
    const failedCount = perSourceResults.filter(r => r.status === "failed").length;
    const runStatus = failedCount === 0 ? "SUCCESS" : (successfulCount > 0 ? "PARTIAL_SUCCESS" : "FAILED");

    // Update CrawlerRun DB record if crawlerRunId exists
    if (crawlerRunId) {
      try {
        const aggregated = {
          newJobs: perSourceResults.reduce((s, r) => s + (r.persist?.jobsInserted || 0), 0),
          updatedJobs: perSourceResults.reduce((s, r) => s + (r.persist?.jobsUpdated || 0), 0),
          duplicateJobs: perSourceResults.reduce((s, r) => s + (r.persist?.duplicatesSkipped || 0), 0),
          skippedKnownJobs: perSourceResults.reduce((s, r) => s + (r.persist?.jobsSkippedKnown || 0), 0),
          // Each persist reports the same full-DB expired count — take it once.
          expiredJobs: Math.max(0, ...perSourceResults.map((r) => r.persist?.expiredJobsDeactivated || 0)),
        };
        await prisma.crawlerRun.update({
          where: { id: crawlerRunId },
          data: {
            finishedAt: runFinishedAt,
            durationMs: runDurationMs,
            status: runStatus,
            successfulSources: successfulCount,
            failedSources: failedCount,
            jobsFetched: allUnifiedJobs.length,
            ...aggregated,
            errorCount: errors.length,
          }
        });
      } catch (dbErr: any) {
        console.warn("[Crawler DB Warning] Could not finalize CrawlerRun:", dbErr.message);
      }
    }

    return {
      crawlerRunId,
      jobs: allUnifiedJobs,
      dtoJobs: allUnifiedJobs,
      errors,
      partial,
      timedOut,
      failedPortals,
      perSource: perSourceResults,
      metrics: {
        totalPagesCrawled,
        jobsDiscovered: allUnifiedJobs.length,
        duplicatesSkipped: perSourceResults.reduce((s, r) => s + (r.persist?.duplicatesSkipped || 0), 0),
        jobsInserted: perSourceResults.reduce((s, r) => s + (r.persist?.jobsInserted || 0), 0),
        jobsUpdated: perSourceResults.reduce((s, r) => s + (r.persist?.jobsUpdated || 0), 0),
        jobsSkippedKnown: perSourceResults.reduce((s, r) => s + (r.persist?.jobsSkippedKnown || 0), 0),
        jobsClosed: perSourceResults.reduce((s, r) => s + (r.closedJobs || 0), 0),
        providerRequests: totalProviderRequests,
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
