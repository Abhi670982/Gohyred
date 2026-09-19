import type { Page, BrowserContext } from "playwright-core";
import { BasePlaywrightProvider } from "./base-provider";
import type {
  NormalizedJob,
  ProviderFetchParams,
  ProviderPageResult,
} from "../core/types";
import { classifyEmploymentType } from "@/lib/utils/classifyEmploymentType";

/**
 * Glassdoor Provider — Multi-Strategy
 *
 * Strategy chain:
 * 1. SerpAPI Google Jobs (site:glassdoor.com)
 * 2. BrightData proxy + Cheerio
 * 3. Direct Playwright browser (likely blocked by Cloudflare)
 */
export class GlassdoorProvider extends BasePlaywrightProvider {
  readonly source = "glassdoor" as const;
  readonly maxPages = 2;
  readonly requestDelayMs = 3000;
  readonly timeoutMs = 35000;

  protected buildPageUrl(params: ProviderFetchParams, pageNum: number): string {
    const query = params.query
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const loc = params.location
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const locLen = loc.length;
    const keyword = encodeURIComponent(params.query);
    if (pageNum > 1) {
      return `https://www.glassdoor.com/Job/${loc}-${query}-jobs-SRCH_IL.0,${locLen}_IN1,${pageNum - 1}.htm?keyword=${keyword}&sortBy=relevance&p=${pageNum}`;
    }
    return `https://www.glassdoor.com/Job/${loc}-${query}-jobs-SRCH_IL.0,${locLen}_IN1,0.htm?keyword=${keyword}&sortBy=relevance`;
  }

  async fetchJobs(
    context: BrowserContext,
    params: ProviderFetchParams
  ): Promise<{ jobs: NormalizedJob[]; pagesFetched: number }> {
    // Strategy 1: SerpAPI Google Jobs
    const serpKey = process.env.SERPAPI_KEY || process.env.SERPAPI_API_KEY || "";
    if (serpKey) {
      try {
        console.log(`[${this.source}] Trying SerpAPI Google Jobs...`);
        return await this.fetchViaSerpAPI(params, serpKey);
      } catch (err: any) {
        console.warn(`[${this.source}] SerpAPI failed: ${err.message}`);
      }
    }

    // Strategy 2: BrightData proxy
    const brightDataKey = process.env.BRIGHTDATA_API_KEY || process.env.BRIGHTDATA_KEY || "";
    if (brightDataKey) {
      try {
        console.log(`[${this.source}] Trying BrightData proxy...`);
        return await this.fetchViaBrightDataProxy(params, brightDataKey);
      } catch (err: any) {
        console.warn(`[${this.source}] BrightData proxy failed: ${err.message}`);
      }
    }

    // Strategy 3: Browser
    console.log(`[${this.source}] All proxy strategies failed, trying browser...`);
    return super.fetchJobs(context, params);
  }

  private async fetchViaSerpAPI(
    params: ProviderFetchParams,
    apiKey: string
  ): Promise<{ jobs: NormalizedJob[]; pagesFetched: number }> {
    const query = encodeURIComponent(`${params.query} ${params.location}`);
    const url = `https://serpapi.com/search?engine=google_jobs&q=${query}&location=${encodeURIComponent(params.location)}&api_key=${apiKey}`;

    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`SerpAPI HTTP ${response.status}`);

    const data = await response.json();
    const rawJobs = data.jobs_results || [];
    if (rawJobs.length === 0) throw new Error("SerpAPI returned 0 jobs");

    const jobs: NormalizedJob[] = rawJobs.map((j: any) => ({
      title: j.title || "",
      company: j.company_name || "",
      location: j.location || params.location,
      description: j.description || `${j.title || ""} at ${j.company_name || ""}`,
      jobUrl: j.share_link || j.apply_options?.[0]?.link || "",
      // Direct application link preserved when SerpAPI exposes one.
      applyUrl: j.apply_options?.[0]?.link || null,
      source: "glassdoor" as const,
      externalJobId: j.job_id || null,
      postedDate: j.detected_extensions?.posted_at || null,
      employmentType: this.detectType(j.title || ""),
      salary: j.detected_extensions?.salary || null,
      remoteType: !!(j.detected_extensions?.work_from_home || (j.location || "").toLowerCase().includes("remote")),
    }));

    return { jobs, pagesFetched: 1 };
  }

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
    if (lower.includes("humans only") || lower.includes("challenge-platform") || lower.includes("captcha") || lower.includes("cf-browser-verification")) {
      throw new Error("ANTI_BOT_BLOCKED: Cloudflare challenge");
    }

    let cheerio: any;
    try { cheerio = require("cheerio"); } catch { throw new Error("CHEERIO_NOT_INSTALLED"); }

    const $ = cheerio.load(html);
    const jobs: NormalizedJob[] = [];

    $("li[data-test='jobListing'], li.JobsList_jobListItem__wjTHv").each((_: number, elem: any) => {
      try {
        const title = $(elem).find("a[data-test='job-title'], a.JobCard_jobTitle__GLyJ1").first().text().trim() || "";
        const company = $(elem).find("a[data-test='employer-name'], span.EmployerProfile_compactEmployerName__LE242").first().text().trim() || "";
        if (!title || !company) return;

        const location = $(elem).find("div[data-test='emp-location'], span.JobCard_location__rCz3x").first().text().trim() || null;
        const jobHref = $(elem).find("a[data-test='job-title'], a.JobCard_jobTitle__GLyJ1").first().attr("href") || "";
        const jobUrl = jobHref.startsWith("http") ? jobHref : `https://www.glassdoor.com${jobHref}`;

        let externalId: string | null = null;
        if (jobUrl) { const m = jobUrl.match(/(\d{6,})/); if (m) externalId = m[1]; }

        jobs.push({
          title, company, location,
          description: $(elem).find("div[data-test='job-desc'], p.job-snippet").first().text().trim() || `${title} at ${company}`,
          jobUrl, source: "glassdoor", externalJobId: externalId,
          postedDate: $(elem).find("div[data-test='job-age']").first().text().trim() || null,
          employmentType: this.detectType(title),
          salary: $(elem).find("div[data-test='job-salary']").first().text().trim() || null,
          remoteType: this.isRemote(location, title),
        });
      } catch { /* skip */ }
    });

    if (jobs.length === 0) throw new Error("BrightData proxy returned 0 parseable jobs");
    return { jobs, pagesFetched: 1 };
  }

  protected async fetchPage(
    page: Page,
    _params: ProviderFetchParams,
    _pageNum: number
  ): Promise<ProviderPageResult> {
    // Check for anti-bot
    const isBlocked = await page
      .$("div#px-captcha, div[class*='captcha'], div[class*='challenge']")
      .then((el) => el !== null)
      .catch(() => false);

    if (isBlocked) {
      console.warn(`[${this.source}] Anti-bot challenge detected. Skipping.`);
      return { jobs: [], hasNextPage: false, totalResultsOnPage: 0 };
    }

    return { jobs: [], hasNextPage: false, totalResultsOnPage: 0 };
  }

  private detectType(title: string): string {
    return classifyEmploymentType({ title, source: "glassdoor" }).standardType;
  }

  private isRemote(location: string | null, title: string): boolean {
    const text = `${location || ""} ${title}`.toLowerCase();
    return text.includes("remote") || text.includes("wfh");
  }
}
