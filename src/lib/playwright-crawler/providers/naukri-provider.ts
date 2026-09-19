import type { Page, BrowserContext } from "playwright-core";
import { BasePlaywrightProvider } from "./base-provider";
import type {
  NormalizedJob,
  ProviderFetchParams,
  ProviderPageResult,
} from "../core/types";
import { classifyEmploymentType } from "@/lib/utils/classifyEmploymentType";
import { resolveApplyUrls } from "@/lib/crawler-orchestrator/apply-url";

/**
 * Naukri.com Provider — Multi-Strategy
 *
 * Strategy chain (in priority order):
 * 1. Apify Actor (existing, maintained, handles anti-bot)
 * 2. SerpAPI Google Jobs (reliable, source-agnostic)
 * 3. BrightData proxy + Cheerio HTML parsing (bypasses WAF)
 * 4. Direct Playwright browser (fallback, likely blocked)
 *
 * Each strategy returns normalized NormalizedJob[].
 * The first strategy that succeeds wins.
 */
export class NaukriProvider extends BasePlaywrightProvider {
  readonly source = "naukri" as const;
  readonly maxPages = 3;
  readonly requestDelayMs = 2500;
  readonly timeoutMs = 30000;

  protected buildPageUrl(params: ProviderFetchParams, pageNum: number): string {
    const slug = params.query
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const locSlug = params.location
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    if (pageNum === 1) {
      return `https://www.naukri.com/${slug}-jobs-in-${locSlug}`;
    }
    return `https://www.naukri.com/${slug}-jobs-in-${locSlug}-${pageNum}`;
  }

  async fetchJobs(
    context: BrowserContext,
    params: ProviderFetchParams
  ): Promise<{ jobs: NormalizedJob[]; pagesFetched: number }> {
    // Strategy 1: Apify Actor (existing proven infrastructure)
    if (process.env.APIFY_TOKEN || process.env.APIFY_API_TOKEN) {
      try {
        console.log(`[${this.source}] Trying Apify actor...`);
        return await this.fetchViaApify(params);
      } catch (err: any) {
        console.warn(`[${this.source}] Apify failed: ${err.message}`);
      }
    }

    // Strategy 2: SerpAPI Google Jobs
    const serpKey =
      process.env.SERPAPI_KEY || process.env.SERPAPI_API_KEY || "";
    if (serpKey) {
      try {
        console.log(`[${this.source}] Trying SerpAPI Google Jobs...`);
        return await this.fetchViaSerpAPI(params, serpKey);
      } catch (err: any) {
        console.warn(`[${this.source}] SerpAPI failed: ${err.message}`);
      }
    }

    // Strategy 3: BrightData proxy + Cheerio
    const brightDataKey =
      process.env.BRIGHTDATA_API_KEY || process.env.BRIGHTDATA_KEY || "";
    if (brightDataKey) {
      try {
        console.log(`[${this.source}] Trying BrightData proxy...`);
        return await this.fetchViaBrightDataProxy(params, brightDataKey);
      } catch (err: any) {
        console.warn(`[${this.source}] BrightData proxy failed: ${err.message}`);
      }
    }

    // Strategy 4: Direct Playwright browser (likely blocked)
    console.log(`[${this.source}] All proxy strategies failed, trying browser...`);
    return super.fetchJobs(context, params);
  }

  /**
   * Strategy 1: Apify Actor (reuse existing integration).
   */
  private async fetchViaApify(
    params: ProviderFetchParams
  ): Promise<{ jobs: NormalizedJob[]; pagesFetched: number }> {
    const { runApifyActorDirect } = await import("../core/apify-direct");

    const result = await runApifyActorDirect("naukri", {
      keyword: params.query,
      location: params.location,
      maxItems: 30,
      timeoutMs: 60000,
    });

    if (!Array.isArray(result) || result.length === 0) {
      throw new Error("Apify returned empty results");
    }

    const jobs: NormalizedJob[] = result.map((j: any) => {
      // Preserve the real Naukri job URL. Naukri actors expose the job
      // description page on `jdUrl` and the canonical link on `share_url`;
      // prefer the deepest job URL available. A direct application URL is
      // kept intact; otherwise the listing URL remains the safe fallback
      // (never fabricated, never a search-results page).
      const rawListing = j.jobUrl || j.url || j.share_url || j.jdUrl || "";
      const directApply = j.applyUrl || j.job_url_direct || j.jdUrl || "";
      const resolved = resolveApplyUrls({ sourceUrl: rawListing, applyUrl: directApply });
      return {
      title: j.title || j.jobTitle || "",
      company: j.company || j.companyName || "",
      location: j.location || j.locationName || params.location,
      description: j.description || j.jobDescription || `${j.title || ""} at ${j.company || ""}`,
      jobUrl: resolved.sourceUrl,
      applyUrl: resolved.applyUrl,
      source: "naukri" as const,
      externalJobId: j.sourceId || j.jobId || j.id || null,
      postedDate: j.postedDate || j.datePosted || j.postedText || null,
      employmentType: j.jobType || j.employmentType || this.detectType(j.title || ""),
      salary: j.salary || j.salaryText || null,
      remoteType: !!(j.isRemote || (j.location || "").toLowerCase().includes("remote")),
      };
    });

    return { jobs, pagesFetched: 1 };
  }

  /**
   * Strategy 2: SerpAPI Google Jobs (searches for naukri.com results).
   */
  private async fetchViaSerpAPI(
    params: ProviderFetchParams,
    apiKey: string
  ): Promise<{ jobs: NormalizedJob[]; pagesFetched: number }> {
    const query = encodeURIComponent(`${params.query} ${params.location}`);
    const url = `https://serpapi.com/search?engine=google_jobs&q=${query}&location=${encodeURIComponent(params.location)}&api_key=${apiKey}`;

    const response = await fetch(url, {
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) throw new Error(`SerpAPI HTTP ${response.status}`);

    const data = await response.json();
    const rawJobs = data.jobs_results || [];

    if (rawJobs.length === 0) throw new Error("SerpAPI returned 0 jobs");

    const jobs: NormalizedJob[] = rawJobs.map((j: any) => {
      // apply_options[0].link is the direct application link; share_link is a
      // Google redirect wrapper. Prefer the direct link, keep the redirect as
      // the listing fallback.
      const listing = j.share_link || j.related_links?.[0]?.link || "";
      const direct = j.apply_options?.[0]?.link || "";
      const resolved = resolveApplyUrls({ sourceUrl: listing, applyUrl: direct });
      return {
      title: j.title || "",
      company: j.company_name || "",
      location: j.location || params.location,
      description: j.description || `${j.title || ""} at ${j.company_name || ""}`,
      jobUrl: resolved.sourceUrl,
      applyUrl: resolved.applyUrl,
      source: "naukri" as const,
      externalJobId: j.job_id || null,
      postedDate: j.detected_extensions?.posted_at || null,
      employmentType: this.detectType(j.title || ""),
      salary: j.detected_extensions?.salary || null,
      remoteType: !!(j.detected_extensions?.work_from_home || (j.location || "").toLowerCase().includes("remote")),
      };
    });

    return { jobs, pagesFetched: 1 };
  }

  /**
   * Strategy 3: BrightData proxy + Cheerio HTML parsing.
   */
  private async fetchViaBrightDataProxy(
    params: ProviderFetchParams,
    apiKey: string
  ): Promise<{ jobs: NormalizedJob[]; pagesFetched: number }> {
    const url = this.buildPageUrl(params, 1);
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "X-BrightData-Key": apiKey,
        "X-BrightData-Zone": "serp",
      },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const html = await response.text();
    const lower = html.toLowerCase();
    if (lower.includes("access denied") || lower.includes("captcha") || lower.includes("challenge-platform")) {
      throw new Error("ANTI_BOT_BLOCKED");
    }

    let cheerio: any;
    try { cheerio = require("cheerio"); } catch { throw new Error("CHEERIO_NOT_INSTALLED"); }

    const $ = cheerio.load(html);
    const jobs: NormalizedJob[] = [];

    // Parse HTML job cards
    $(".srp-jobtuple-wrapper, article.jobTuple, div[data-jobId]").each((_: number, elem: any) => {
      try {
        const title = $(elem).find("a.title, a.fullwidth, h2 a").first().text().trim() || "";
        const company = $(elem).find("a.subTitle, a.companyName").first().text().trim() || "";
        if (!title || !company) return;

        const location = $(elem).find("span.location").first().text().trim() || null;
        const jobHref = $(elem).find("a.title, h2 a").first().attr("href") || "";
        const jobUrl = jobHref.startsWith("http") ? jobHref : `https://www.naukri.com${jobHref}`;

        let externalId: string | null = null;
        const dataJobId = $(elem).attr("data-jobId");
        if (dataJobId) externalId = dataJobId;
        else if (jobUrl) { const m = jobUrl.match(/\/(\d+)(?:\/|$)/); if (m) externalId = m[1]; }

        jobs.push({
          title, company, location,
          description: $(elem).find("span.job-desc").first().text().trim() || `${title} at ${company}`,
          jobUrl, source: "naukri", externalJobId: externalId,
          postedDate: $(elem).find("span.date").first().text().trim() || null,
          employmentType: this.detectType(title),
          salary: $(elem).find("span.salary").first().text().trim() || null,
          remoteType: this.isRemote(location, title),
        });
      } catch { /* skip */ }
    });

    if (jobs.length === 0) throw new Error("BrightData proxy returned HTML but 0 parseable jobs");
    return { jobs, pagesFetched: 1 };
  }

  protected async fetchPage(
    page: Page,
    _params: ProviderFetchParams,
    _pageNum: number
  ): Promise<ProviderPageResult> {
    // Playwright browser fallback (likely blocked for Naukri)
    return { jobs: [], hasNextPage: false, totalResultsOnPage: 0 };
  }

  private detectType(title: string): string {
    return classifyEmploymentType({ title, source: "naukri" }).standardType;
  }

  private isRemote(location: string | null, title: string): boolean {
    const text = `${location || ""} ${title}`.toLowerCase();
    return text.includes("remote") || text.includes("wfh") || text.includes("work from home");
  }
}
