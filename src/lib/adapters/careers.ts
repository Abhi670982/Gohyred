import crypto from "crypto";
import { extractNormalizedSkills } from "../skills-extractor";
import { SourceAdapter, FetchQuery, UnifiedJob } from "./types";
import { companies, CompanySource } from "../jobs/companySearchUrls";
import { classifyEmploymentType } from "../utils/classifyEmploymentType";
import { isTransientError, classifyCompanyError } from "../company-crawler/errors";
import { getCompanyFetchRetryLimit, getCompanyFetchConcurrency } from "../company-crawler/constants";
import {
  updateCompanyCrawlerLiveRunProgress,
  type CompanyCrawlerCompanyOutcome,
} from "../company-crawler/live-status";
import {
  RawATSJob,
  fetchGreenhouseJobs,
  fetchLeverJobs,
  fetchAshbyJobs,
  fetchSmartRecruitersJobsDetailed,
  fetchRecruiteeJobs,
  fetchWorkableJobs,
  fetchBreezyJobs,
} from "./ats-apis";
import { canonicalizeUrl } from "../url-cleaner";
import {
  isCompanyInBackoff,
  recordCompanyCrawlSuccess,
  recordCompanyCrawlFailure,
} from "../company-crawl-state";

// Cache in-flight ATS API requests per company to prevent duplicate fetches across concurrent search queries
const apiCache = new Map<string, { data: RawATSJob[]; timestamp: number; partial?: boolean }>();
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes cache

const BACKOFF_BASE_MS = 1000;

/** SerpAPI has no pagination stream — a single google_jobs page per company is
 *  the default. Env-tunable, hard-clamped to 1..3 pages (each page = 10 jobs
 *  = one paid request per company per page). */
const SERPAPI_REQUEST_TIMEOUT_MS = 30_000;
const SERPAPI_UNKNOWN_MAX_PAGES_DEFAULT = 1;
const SERPAPI_UNKNOWN_MAX_PAGES_MIN = 1;
const SERPAPI_UNKNOWN_MAX_PAGES_MAX = 3;

export function getSerpUnknownMaxPages(): number {
  const raw = process.env.SERPAPI_UNKNOWN_MAX_PAGES ?? String(SERPAPI_UNKNOWN_MAX_PAGES_DEFAULT);
  const val = parseInt(raw, 10);
  if (Number.isFinite(val) && val >= SERPAPI_UNKNOWN_MAX_PAGES_MIN) {
    return Math.min(val, SERPAPI_UNKNOWN_MAX_PAGES_MAX);
  }
  return SERPAPI_UNKNOWN_MAX_PAGES_DEFAULT;
}

/**
 * Builds a per-company SerpAPI google_jobs query. Per-company (instead of one
 * giant OR across every unknown company) keeps attribution exact: results are
 * matched against that ONE company, so a job found by the "Search.io" result
 * set cannot leak into an unrelated company's board.
 */
export function buildUnknownCompanySerpQuery(company: string): string {
  const name = (company || "").trim().replace(/"/g, "");
  if (!name) return `"software" OR "developer" OR "engineer" OR "tech" OR "data"`;
  return `("software" OR "developer" OR "engineer" OR "tech" OR "data") (company:"${name}")`;
}

/** Exact, case-insensitive attribution of a SerpAPI job to one configured company. */
export function pickUnknownCompanyMatch(
  candidates: CompanySource[],
  companyName: unknown
): CompanySource | undefined {
  if (typeof companyName !== "string" || !companyName.trim()) return undefined;
  const name = companyName.trim().toLowerCase();
  return candidates.find((c) => c.company.trim().toLowerCase() === name);
}

/**
 * ATS types the careers crawler currently has a real fetch branch for. Anything
 * else (workday/custom) is declared `not_attempted` rather than a misleading
 * "empty board" — an unimplemented ATS must never masquerade as an empty one.
 */
export const SUPPORTED_CAREER_ATS_TYPES: readonly string[] = [
  "greenhouse",
  "lever",
  "ashby",
  "smartrecruiters",
  "recruitee",
  "workable",
  "breezy",
];
export const UNSUPPORTED_ATS_TYPE_REASON = "UNSUPPORTED_ATS_TYPE";

export function isSupportedCareerAtsType(atsType: string): boolean {
  return SUPPORTED_CAREER_ATS_TYPES.includes(atsType);
}

async function getCachedApiJobs(
  companyName: string,
  fetcher: () => Promise<RawATSJob[]>
): Promise<RawATSJob[]> {
  const cached = apiCache.get(companyName);
  const now = Date.now();

  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  // NOTE: fetch errors are NEVER masked by a stale cache — a failed board must
  // be recorded as FAILED (not SUCCESS-with-stale) so the error is actionable.
  const data = await fetcher();
  apiCache.set(companyName, { data, timestamp: now });
  return data;
}

/**
 * Cached variant for SmartRecruiters that ALSO caches the `partial` health
 * signal, so a cached result set cannot masks a mid-board incompleteness that
 * happened on the fetch that populated the cache.
 */
async function getCachedSmartRecruitersJobs(
  companyName: string,
  fetcher: () => Promise<{ jobs: RawATSJob[]; partial: boolean }>
): Promise<{ jobs: RawATSJob[]; partial: boolean }> {
  const cached = apiCache.get(companyName);
  const now = Date.now();

  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    return { jobs: cached.data, partial: cached.partial ?? false };
  }

  const res = await fetcher();
  apiCache.set(companyName, { data: res.jobs, timestamp: now, partial: res.partial });
  return res;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Bounded transient-only retry. Never retries permanent failures (HTTP
 * 400/401/403/404, malformed) — only timeout/network, 429, and temporary 5xx.
 */
async function fetchWithTransientRetry<T>(
  companyName: string,
  fetcher: () => Promise<T>
): Promise<T> {
  const maxAttempts = getCompanyFetchRetryLimit();
  if (maxAttempts <= 1) {
    return fetcher();
  }

  let attempt = 0;
  for (;;) {
    try {
      return await fetcher();
    } catch (err: any) {
      attempt++;
      if (attempt >= maxAttempts || !isTransientError(err)) {
        throw err;
      }
      const delay = BACKOFF_BASE_MS * Math.pow(2, attempt - 1);
      console.log(
        `[Careers Adapter] Transient error for ${companyName} (${err?.message || err}). Retry ${attempt}/${maxAttempts - 1} in ${delay}ms.`
      );
      await sleep(delay);
    }
  }
}

/**
 * Parses SerpAPI's human-relative "posted_at" text (e.g. "1 week ago",
 * "today", "a month ago") into a real Date, or undefined when unknown — NEVER
 * a `new Date()` crawl-time fallback (that would fake a posting date).
 */
export function parseSerpDate(postedAtText: unknown): string | undefined {
  if (typeof postedAtText !== "string" || !postedAtText.trim()) return undefined;
  const t = postedAtText.trim().toLowerCase();
  const now = new Date();

  if (t === "today" || t === "just now" || t === "now") return now.toISOString();
  if (t === "yesterday") {
    return new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  }

  const match = t.match(/(\d+)\s*(minute|hour|day|week|month)s?\s*ago/);
  if (match) {
    const amount = parseInt(match[1], 10);
    const unit = match[2];
    let ms = 0;
    if (unit === "minute") ms = amount * 60 * 1000;
    else if (unit === "hour") ms = amount * 60 * 60 * 1000;
    else if (unit === "day") ms = amount * 24 * 60 * 60 * 1000;
    else if (unit === "week") ms = amount * 7 * 24 * 60 * 60 * 1000;
    else if (unit === "month") ms = amount * 30 * 24 * 60 * 60 * 1000;
    return new Date(now.getTime() - ms).toISOString();
  }

  // Absolute ISO-ish dates parse cleanly, otherwise leave undefined (dateless).
  const parsed = new Date(t);
  return isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

/**
 * Checks if a job title matches the skill keyword using boundary-aware logic.
 */
function matchesSkill(title: string, skill: string): boolean {
  const tLower = title.toLowerCase();
  const sLower = skill.toLowerCase().trim();

  // 1. Direct substring match
  if (tLower.includes(sLower)) return true;

  // 2. Specific cases
  if (sLower.includes("frontend") || sLower.includes("front-end")) {
    return tLower.includes("frontend") || tLower.includes("front-end") || tLower.includes("ui") || tLower.includes("ux");
  }
  if (sLower.includes("backend") || sLower.includes("back-end")) {
    return tLower.includes("backend") || tLower.includes("back-end");
  }
  if (sLower.includes("fullstack") || sLower.includes("full-stack") || sLower.includes("full stack")) {
    return tLower.includes("fullstack") || tLower.includes("full-stack") || tLower.includes("full stack");
  }
  if (sLower.includes("software engineer") || sLower.includes("software developer") || sLower === "developer" || sLower === "engineer") {
    return tLower.includes("software") || tLower.includes("engineer") || tLower.includes("developer") || tLower.includes("programmer");
  }

  return false;
}

export class CareersAdapter implements SourceAdapter {
  source = "careers" as const;

  /**
   * Per-company crawl metrics for the CURRENT run, surfaced by pipeline.ts so
   * run-level telemetry (successful/failed sources) can be persisted on the
   * reusable CrawlerRun row. Read-only externally via getCompanyMetrics().
   */
  companyMetrics: {
    attempted: number;
    success: number;
    empty: number;
    partial: number;
    failed: number;
    backoffSkipped: number;
  } = { attempted: 0, success: 0, empty: 0, partial: 0, failed: 0, backoffSkipped: 0 };

  /**
   * Per-company OUTCOME for the current run (success/empty/failed/backoff_skipped).
   * This is the trust signal the pipeline uses for PER-COMPANY reconciliation:
   * only reachable boards (or SerpAPI companies with ≥1 matched job) are safe
   * to reconcile. Read-only externally via getCompanyOutcomes().
   */
  companyOutcomes: Record<string, { outcome: CompanyCrawlerCompanyOutcome; error?: string | null }> = {};

  getCompanyMetrics() {
    return { ...this.companyMetrics };
  }

  getCompanyOutcomes() {
    return { ...this.companyOutcomes };
  }

  async fetchJobs(query: FetchQuery): Promise<any[]> {
    const startTime = Date.now();
    const skill = query.keywords[0] || "software engineer";
    const allJobs: any[] = [];
    const seenHashes = new Set<string>();
    // Companies matched via the SerpAPI "unknown" pass (≥1 job attributed).
    const matchedUnknownCompanies = new Set<string>();

    this.companyMetrics = { attempted: 0, success: 0, empty: 0, partial: 0, failed: 0, backoffSkipped: 0 };
    this.companyOutcomes = {};

    const unknownCompanies = companies.filter(
      (c: CompanySource) => c.enabled !== false && c.atsType === "unknown"
    );

    let rawPostingsFetched = 0;

    // Step 1: SerpAPI call for unknown companies first
    if (unknownCompanies.length > 0) {
      let keys: string[] = [];
      const keysStr = process.env.SERPAPI_KEYS || "";
      if (keysStr) {
        keys = keysStr.split(",")
          .map(k => k.trim().replace(/^["']|["']$/g, '').replace(/[\r\n]/g, ''))
          .filter(Boolean);
      } else {
        const k1 = process.env.SERPAPI_KEY || process.env.SERPAPI_API_KEY || "";
        const k2 = process.env.SERPAPI_KEY_TWO || process.env.SERP_API_KEY_TWO || "";
        const k3 = process.env.SERPAPI_KEY_THREE || process.env.SERP_API_KEY_THREE || "";
        keys = [k1, k2, k3].map(k => k.trim().replace(/^["']|["']$/g, '').replace(/[\r\n]/g, '')).filter(Boolean);
      }

      if (keys.length > 0) {
        const maxPages = getSerpUnknownMaxPages();

        for (const company of unknownCompanies) {
          const serpQuery = buildUnknownCompanySerpQuery(company.company);
          const baseUrl = `https://serpapi.com/search.json?engine=google_jobs&q=${encodeURIComponent(serpQuery)}&location=${encodeURIComponent("India")}&chips=date_posted:month&api_key=`;

          for (let page = 0; page < maxPages; page++) {
            let pageHandled = false;

            // Key rotation stays error-driven and bounded by keys.length; a
            // successful page keeps the current key (quota only consumes on
            // request anyway).
            let keyIndex = 0;
            let retryCount = 0;

            while (true) {
              const apiKey = keys[keyIndex];
              if (!apiKey) break;

              try {
                const url = `${baseUrl}start=${page * 10}`;
                console.log(`[Careers Adapter SerpAPI] Fetching page ${page + 1}/${maxPages} for "${company.company}" via key index ${keyIndex}...`);
                const res = await fetch(url, { signal: AbortSignal.timeout(SERPAPI_REQUEST_TIMEOUT_MS) });
                if (!res.ok) {
                  if ((res.status === 429 || res.status === 402) && keyIndex < keys.length - 1 && retryCount < keys.length - 1) {
                    keyIndex++;
                    retryCount++;
                    continue;
                  }
                  throw new Error(`HTTP ${res.status}`);
                }

                const data = await res.json();
                const rawJobs = data.jobs_results || [];
                console.log(`[Careers Adapter SerpAPI] Page ${page + 1} for "${company.company}" returned ${rawJobs.length} raw result(s).`);
                rawPostingsFetched += rawJobs.length;

                for (const rj of rawJobs) {
                  // Exact per-company attribution — a per-company query cannot
                  // leak results into an unrelated configured company.
                  const matchCompany = pickUnknownCompanyMatch([company], rj.company_name);

                  if (matchCompany) {
                    matchedUnknownCompanies.add(matchCompany.company);
                    this.companyOutcomes[matchCompany.company] = { outcome: "success", error: null };
                    const rawObj = {
                      title: rj.title || "Software Engineer",
                      company: matchCompany.company,
                      location: rj.location || "India",
                      description: rj.description || "",
                      url: rj.apply_options?.[0]?.link || rj.related_links?.[0]?.link || rj.share_link || matchCompany.careersUrl,
                      // Parse human-relative "posted_at" text; NEVER fallback to
                      // crawl-time `new Date()`. Unknown → dateless (kept, age unknown).
                      first_published_at: parseSerpDate(rj.detected_extensions?.posted_at),
                      jobType: rj.detected_extensions?.schedule_type || "full-time",
                      sourceJobId: rj.job_id || null,
                      _isCareersCrawled: true,
                    };

                    const mapped = this.mapToUnified(rawObj);
                    if (!seenHashes.has(mapped.dedupeHash)) {
                      seenHashes.add(mapped.dedupeHash);
                      allJobs.push({
                        ...rawObj,
                        _mappedHash: mapped.dedupeHash,
                      });
                    }
                  }
                }
                pageHandled = true;
                break;
              } catch (err: any) {
                if (keyIndex < keys.length - 1 && retryCount < keys.length - 1) {
                  keyIndex++;
                  retryCount++;
                  continue;
                }
                console.error(`[Careers Adapter SerpAPI Failed] ${company.company} page ${page + 1}:`, err.message || err);
                break;
              }
            }

            // Fatal page error (or key exhaustion) stops the remaining pages
            // for THIS company but never blocks the next company's query.
            if (!pageHandled) break;
          }
        }
      }
    }

    // Publish live progress after the SerpAPI pass (before the ATS fan-out) so
    // the admin poller shows movement without querying Postgres.
    await updateCompanyCrawlerLiveRunProgress({
      processedCompanies: matchedUnknownCompanies.size,
      failedCompanies: this.companyMetrics.failed,
      jobsFetched: rawPostingsFetched,
    }).catch(() => {});

    // Step 2: Fetch 0-cost jobs from active ATS known companies
    const activeAtsCompanies = companies.filter(
      (c: CompanySource) => c.enabled !== false && c.atsType !== "unknown"
    );

    console.log(
      `[Careers Adapter] Starting shared board acquisition for skill: "${skill}" across ${activeAtsCompanies.length} verified ATS companies`
    );

    let attemptedCompanies = 0;
    let successfulCompanies = 0;
    let failedCompanies = 0;

    const providerMetrics: Record<string, { total: number; success: number; failed: number }> = {};

    const BATCH_SIZE = getCompanyFetchConcurrency(); // bounded, env-configurable concurrency
    for (let i = 0; i < activeAtsCompanies.length; i += BATCH_SIZE) {
      const batch = activeAtsCompanies.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(
        batch.map(async (company: CompanySource) => {
          const provider = company.atsType.toUpperCase();
          if (!providerMetrics[provider]) {
            providerMetrics[provider] = { total: 0, success: 0, failed: 0 };
          }
          providerMetrics[provider].total++;

          // Unsupported ATS type (e.g. workday/custom with no fetch branch yet)
          // is declared not_attempted BEFORE the attempted counter — an
          // unimplemented ATS must never masquerade as an empty board, and it
          // must not count as "attempted" for run-status math.
          if (!isSupportedCareerAtsType(company.atsType)) {
            this.companyOutcomes[company.company] = {
              outcome: "not_attempted",
              error: `${UNSUPPORTED_ATS_TYPE_REASON}:${company.atsType}`,
            };
            return;
          }

          const inBackoff = await isCompanyInBackoff(company.company);
          if (inBackoff) {
            this.companyMetrics.backoffSkipped++;
            this.companyOutcomes[company.company] = { outcome: "backoff_skipped", error: null };
            return;
          }

          this.companyMetrics.attempted++;
          attemptedCompanies++;
          try {
            let rawJobs: RawATSJob[] = [];
            // Reachable-but-incomplete (currently only SmartRecruiters mid-board
            // pagination failure or the MAX_JOBS cap).
            let rawJobsPartial = false;
            const slug = company.slug || company.id;
            const companyName = company.company;

            if (company.atsType === "greenhouse") {
              rawJobs = await fetchWithTransientRetry(companyName, () => getCachedApiJobs(companyName, () => fetchGreenhouseJobs(slug)));
            } else if (company.atsType === "lever") {
              rawJobs = await fetchWithTransientRetry(companyName, () => getCachedApiJobs(companyName, () => fetchLeverJobs(slug)));
            } else if (company.atsType === "ashby") {
              rawJobs = await fetchWithTransientRetry(companyName, () => getCachedApiJobs(companyName, () => fetchAshbyJobs(slug)));
            } else if (company.atsType === "smartrecruiters") {
              const sr = await fetchWithTransientRetry(companyName, () =>
                getCachedSmartRecruitersJobs(companyName, () => fetchSmartRecruitersJobsDetailed(slug))
              );
              rawJobs = sr.jobs;
              rawJobsPartial = sr.partial;
            } else if (company.atsType === "recruitee") {
              rawJobs = await fetchWithTransientRetry(companyName, () => getCachedApiJobs(companyName, () => fetchRecruiteeJobs(slug)));
            } else if (company.atsType === "workable") {
              rawJobs = await fetchWithTransientRetry(companyName, () => getCachedApiJobs(companyName, () => fetchWorkableJobs(slug)));
            } else if (company.atsType === "breezy") {
              rawJobs = await fetchWithTransientRetry(companyName, () => getCachedApiJobs(companyName, () => fetchBreezyJobs(slug)));
            }

            rawPostingsFetched += rawJobs.length;
            // Distinguish SUCCESS-with-jobs / SUCCESS-with-0 (a valid empty
            // board) from PARTIAL (reachable but provably incomplete) and
            // FAILED (an errored fetch).
            if (rawJobs.length > 0) {
              if (rawJobsPartial) {
                this.companyMetrics.partial++;
                this.companyOutcomes[companyName] = { outcome: "partial", error: "PARTIAL_BOARD_FETCH" };
              } else {
                this.companyMetrics.success++;
                this.companyOutcomes[companyName] = { outcome: "success", error: null };
              }
            } else if (rawJobsPartial) {
              this.companyMetrics.partial++;
              this.companyOutcomes[companyName] = { outcome: "partial", error: "PARTIAL_BOARD_FETCH" };
            } else {
              this.companyMetrics.empty++;
              this.companyOutcomes[companyName] = { outcome: "empty", error: null };
            }
            // Reachability (what recordCompanyCrawlSuccess tracks) is independent
            // of completeness — a partial board is still healthy.
            await recordCompanyCrawlSuccess(companyName, rawJobs.length, company.careersUrl);
            successfulCompanies++;
            providerMetrics[provider].success++;

            for (const job of rawJobs) {
              const mapped = this.mapToUnified({
                ...job,
                company: companyName,
                _isCareersCrawled: true,
              });

              if (!seenHashes.has(mapped.dedupeHash)) {
                seenHashes.add(mapped.dedupeHash);
                allJobs.push({
                  ...job,
                  company: companyName,
                  _isCareersCrawled: true,
                  _mappedHash: mapped.dedupeHash,
                });
              }
            }
          } catch (err: any) {
            this.companyMetrics.failed++;
            failedCompanies++;
            providerMetrics[provider].failed++;
            const errorMessage = err?.message || "Fetch failed";
            this.companyOutcomes[company.company] = { outcome: "failed", error: errorMessage };
            await recordCompanyCrawlFailure(company.company, errorMessage, company.careersUrl);
            console.error(`[Careers Adapter] Failed to fetch for ${company.company} [${classifyCompanyError(err)}]: ${errorMessage}`);
          }
        })
      );

      // Publish bounded live progress after each batch (cheap Redis SET; no-op
      // when no crawl is active in this process).
      await updateCompanyCrawlerLiveRunProgress({
        processedCompanies:
          attemptedCompanies + this.companyMetrics.backoffSkipped + matchedUnknownCompanies.size,
        failedCompanies: this.companyMetrics.failed,
        jobsFetched: rawPostingsFetched,
      }).catch(() => {});
    }

    const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);

    console.log(`\n============================================================`);
    console.log(`=== COMPANY CAREERS ACQUISITION METRICS ===`);
    console.log(`============================================================`);
    console.log(`   Companies Configured:  ${companies.length}`);
    console.log(`   Verified ATS Sources:  ${activeAtsCompanies.length}`);
    console.log(`   Companies Attempted:   ${attemptedCompanies}`);
    console.log(`   Companies Successful:  ${successfulCompanies}`);
    console.log(`   Companies Failed:      ${failedCompanies}`);
    console.log(`   Companies Partial:     ${this.companyMetrics.partial}`);
    console.log(`   Companies Backoff-Skip: ${this.companyMetrics.backoffSkipped}`);
    console.log(`   Companies Empty(0-jobs): ${this.companyMetrics.empty}`);
    console.log(`   Unknown Co. Matched:   ${matchedUnknownCompanies.size}`);
    console.log(`   Raw Jobs Fetched:      ${rawPostingsFetched}`);
    console.log(`   Unique Matched Jobs:   ${allJobs.length}`);
    console.log(`   Duration:              ${durationSec}s`);
    console.log(`------------------------------------------------------------`);
    console.log(`Provider Health Breakdown:`);
    for (const [p, metrics] of Object.entries(providerMetrics)) {
      console.log(`   - ${p.padEnd(16)}: ${metrics.success}/${metrics.total} successful (${metrics.failed} failed)`);
    }
    console.log(`============================================================\n`);

    return allJobs;
  }

  mapToUnified(raw: any): UnifiedJob {
    const title = (raw.title || "").trim();
    const company = (raw.company || "").trim();
    const location = (raw.location || "Remote").trim();

    const sourceJobId = raw.sourceJobId ? String(raw.sourceJobId).trim() : undefined;
    const rawApplyUrl = raw.url || null;
    const applyUrl = canonicalizeUrl(rawApplyUrl);

    let dedupeInput = "";
    if (sourceJobId) {
      dedupeInput = `careers:${company.toLowerCase()}:${sourceJobId.toLowerCase()}`;
    } else if (applyUrl) {
      dedupeInput = applyUrl.toLowerCase();
    } else {
      dedupeInput = `${company}:${title}:${location}`.toLowerCase();
    }

    const dedupeHash = crypto
      .createHash("sha256")
      .update(dedupeInput)
      .digest("hex");

    const description = raw.description || raw.content || `${title} at ${company}. Location: ${location}.`;
    const explicitAtsSkills: string[] = Array.isArray(raw.skills) ? raw.skills.map((s: any) => String(s)) : [];
    if (raw._skill) {
      explicitAtsSkills.push(String(raw._skill));
    }
    const extractedSkills = extractNormalizedSkills(title, description, explicitAtsSkills);

    const isRemote =
      location.toLowerCase().includes("remote") ||
      location.toLowerCase().includes("anywhere") ||
      location.toLowerCase().includes("work from home");

    const empRes = classifyEmploymentType({
      title,
      rawType: raw.jobType || raw.commitment,
      source: "careers",
    });
    const jobType = empRes.standardType;

    let experienceLevel: "entry" | "mid" | "senior" | "lead" | null = null;
    const titleLower = title.toLowerCase();
    if (jobType === "internship") {
      experienceLevel = "entry";
    } else if (titleLower.includes("senior") || titleLower.includes("sr.") || titleLower.includes("sr ")) {
      experienceLevel = "senior";
    } else if (titleLower.includes("lead") || titleLower.includes("principal") || titleLower.includes("staff")) {
      experienceLevel = "lead";
    } else if (
      titleLower.includes("junior") ||
      titleLower.includes("jr.") ||
      titleLower.includes("entry")
    ) {
      experienceLevel = "entry";
    } else {
      experienceLevel = "mid";
    }

    let postedAtDate: Date | null = null;
    let dateConfidence: "exact" | "estimated" | "unknown" = "unknown";

    const candidateDateStr =
      raw.first_published_at ||
      raw.createdAt ||
      raw.publishedAt ||
      raw.releasedDate ||
      raw.created_at ||
      raw.published_at ||
      raw.postedOn ||
      raw.postedAt ||
      raw.updated_at;

    if (candidateDateStr) {
      const parsed = new Date(candidateDateStr);
      if (!isNaN(parsed.getTime())) {
        postedAtDate = parsed;
        dateConfidence = raw.dateConfidence || "exact";
      }
    }

    const city = raw.parsedLocation?.city || location.split(",")[0]?.trim() || null;
    const country = raw.parsedLocation?.countryCode === "IN" ? "India" : (location.split(",").pop()?.trim() || null);

    return {
      sourceJobId,
      sourceId: sourceJobId || dedupeHash.substring(0, 12),
      source: this.source,
      sourceUrl: canonicalizeUrl(raw.url) || "",
      applyUrl,
      title,
      company,
      companyLogoUrl: null,
      location,
      city,
      country,
      isRemote: raw.parsedLocation ? raw.parsedLocation.remoteEligible : isRemote,
      jobType,
      experienceLevel,
      skills: extractedSkills,
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: null,
      salaryPeriod: null,
      description,
      descriptionHtml: `<p>${description}</p>`,
      postedAt: postedAtDate,
      dateConfidence,
      expiresAt: null,
      fetchedAt: new Date(),
      dedupeHash,
    };
  }
}
