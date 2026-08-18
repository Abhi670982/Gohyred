import { JobPortalSource } from "../adapters/base-adapter";
import { inspectHtmlForAntiBot } from "../../brightdata-proxy";
import { classifyCrawlerError } from "../error-classifier";
import { JobProvider, JobProviderFetchParams, JobProviderResult } from "./job-provider.interface";
import { parseCheerioHtmlJobs } from "./cheerio-parser";

export class ScraperApiProvider implements JobProvider {
  readonly name = "ScraperAPI";

  supportsSource(source: JobPortalSource): boolean {
    return source === "internshala" || source === "linkedin" || source === "naukri" || source === "indeed" || source === "wellfound" || source === "foundit";
  }

  async fetchJobs(params: JobProviderFetchParams): Promise<JobProviderResult> {
    const { source, keywords, location, page } = params;
    const apiKey = process.env.SCRAPERAPI_KEY || process.env.SCRAPER_API_KEY || process.env.ScraperAPI || process.env.scraperapi || "";

    if (!apiKey) {
      console.warn("[ScraperApiProvider] SCRAPERAPI_KEY is not configured in .env");
      return {
        status: "FAILED",
        jobs: [],
        provider: this.name,
        source,
        error: "SCRAPERAPI_KEY is not configured",
        errorCategory: "AUTH_ERROR",
        retryCount: 0,
        requestCount: 0,
      };
    }

    let keywordStr = keywords.join(" ");
    const isOrSupported = source === "linkedin" || source === "indeed" || source === "wellfound";
    if (!isOrSupported && keywordStr.includes(" OR ")) {
      keywordStr = keywordStr.split(" OR ")[0];
    }
    const encodedKeyword = encodeURIComponent(keywordStr);

    let targetUrl = "";
    if (source === "internshala") {
      targetUrl = `https://internshala.com/internships/keywords-${encodedKeyword}/page-${page}/`;
    } else if (source === "linkedin") {
      targetUrl = `https://www.linkedin.com/jobs/search?keywords=${encodedKeyword}&location=Worldwide&start=${(page - 1) * 25}`;
    } else if (source === "indeed") {
      targetUrl = `https://www.indeed.com/jobs?q=${encodedKeyword}&l=Worldwide&start=${(page - 1) * 10}`;
    } else if (source === "naukri") {
      const slug = keywordStr.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      targetUrl = page === 1
        ? `https://www.naukri.com/${slug}-jobs-in-india`
        : `https://www.naukri.com/${slug}-jobs-in-india-${page}`;
    } else if (source === "wellfound") {
      targetUrl = `https://wellfound.com/jobs?q=${encodedKeyword}`;
    } else if (source === "foundit") {
      targetUrl = `https://www.foundit.in/seeker/job-search?query=${encodedKeyword}&locations=${encodeURIComponent(location || "Worldwide")}&start=${(page - 1) * 15}`;
    }

    const requestCount = 1;
    const retryCount = 0;

    // Build the ScraperAPI URL. Use premium=true for LinkedIn / Indeed to guarantee bypass
    const isPremiumNeeded = source === "linkedin" || source === "indeed" || source === "wellfound";
    const proxyUrl = `http://api.scraperapi.com?api_key=${apiKey}&url=${encodeURIComponent(targetUrl)}&country_code=us${isPremiumNeeded ? "&premium=true" : ""}`;

    try {
      console.log(`[ScraperApiProvider] Fetching ${source} via ScraperAPI (Premium: ${isPremiumNeeded}): ${targetUrl}`);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);

      const res = await fetch(proxyUrl, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw { status: res.status, message: `ScraperAPI HTTP ${res.status} error` };
      }

      const html = await res.text();
      if (!html || html.length < 500) {
        return {
          status: "NO_DATA",
          jobs: [],
          provider: this.name,
          source,
          retryCount,
          requestCount,
        };
      }

      const antiBot = inspectHtmlForAntiBot(html);
      if (antiBot.isBlocked) {
        throw new Error(`ANTI_BOT_BLOCKED (${antiBot.reason}): ScraperAPI request got blocked at ${targetUrl}`);
      }

      const rawJobs = parseCheerioHtmlJobs(source, html, targetUrl);

      if (rawJobs.length === 0) {
        return {
          status: "NO_DATA",
          jobs: [],
          provider: this.name,
          source,
          retryCount,
          requestCount,
        };
      }

      return {
        status: "SUCCESS",
        jobs: rawJobs,
        provider: this.name,
        source,
        retryCount,
        requestCount,
      };
    } catch (err: any) {
      const classification = classifyCrawlerError(err);
      console.warn(`[ScraperApiProvider Failed] ${source}: ${classification.message}`);

      return {
        status: "FAILED",
        jobs: [],
        provider: this.name,
        source,
        error: classification.message,
        errorCategory: classification.category,
        retryCount,
        requestCount,
      };
    }
  }
}
