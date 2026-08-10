import { JobPortalSource } from "../adapters/base-adapter";
import { classifyCrawlerError } from "../error-classifier";
import { JobProvider, JobProviderFetchParams, JobProviderResult } from "./job-provider.interface";
import { isAuthorizedCrawlerExecution } from "../crawler";
import { providerUsageManager } from "../provider-usage-manager";

export class SerpApiProvider implements JobProvider {
  readonly name = "SerpAPI";

  supportsSource(source: JobPortalSource): boolean {
    return source === "linkedin" || source === "naukri" || source === "indeed" || source === "foundit" || source === "internshala";
  }

  async fetchJobs(params: JobProviderFetchParams): Promise<JobProviderResult> {
    if (!isAuthorizedCrawlerExecution()) {
      return {
        status: "FAILED",
        jobs: [],
        provider: this.name,
        source: params.source,
        error: "UNAUTHORIZED_PROVIDER_ACCESS: SerpAPI can only be executed within an authorized crawler run context.",
        errorCategory: "UNAUTHORIZED_PROVIDER_ACCESS",
        retryCount: 0,
        requestCount: 0,
      };
    }

    const { source, keywords, location, page } = params;
    const keywordStr = keywords.join(" ");

    // Central usage & circuit breaker check
    const check = providerUsageManager.canUseProvider(this.name, source, keywordStr, location || "India", page);
    if (!check.allowed) {
      console.log(`[SerpApiProvider Usage Blocked] ${source} -> ${check.reason}`);
      return {
        status: "FAILED",
        jobs: [],
        provider: this.name,
        source,
        error: check.reason,
        errorCategory: "ACCOUNT_LIMIT",
        retryCount: 0,
        requestCount: 0,
        skipped: true,
        skipReason: check.reason,
      };
    }

    const rawApiKey = process.env.SERPAPI_KEY || process.env.SERPAPI_API_KEY || "";
    const apiKey = rawApiKey.trim().replace(/^["']|["']$/g, '').replace(/[\r\n]/g, '');

    console.log(`[SerpApiProvider Diagnostics] Source: ${source} | SERPAPI_KEY_PRESENT=${Boolean(apiKey)} | Key Length: ${apiKey.length}`);

    if (!apiKey) {
      providerUsageManager.recordFailure(this.name, "AUTH_ERROR", "SERPAPI_KEY environment variable is missing or empty");
      return {
        status: "FAILED",
        jobs: [],
        provider: this.name,
        source,
        error: "SERPAPI_KEY environment variable is missing or empty",
        errorCategory: "AUTH_ERROR",
        retryCount: 0,
        requestCount: 0,
      };
    }

    let siteDomain = "";
    if (source === "linkedin") siteDomain = "linkedin.com";
    else if (source === "naukri") siteDomain = "naukri.com";
    else if (source === "indeed") siteDomain = "indeed.com";
    else if (source === "foundit") siteDomain = "foundit.in";
    else if (source === "internshala") siteDomain = "internshala.com";

    const query = siteDomain ? `${keywordStr} site:${siteDomain}` : keywordStr;
    const startOffset = (page - 1) * 10;
    const url = `https://serpapi.com/search.json?engine=google_jobs&q=${encodeURIComponent(query)}&location=${encodeURIComponent(location || "India")}&start=${startOffset}&api_key=${apiKey}`;

    providerUsageManager.markFingerprintRequested(this.name, source, keywordStr, location || "India", page);
    providerUsageManager.recordAttempt(this.name, 0);

    let requestCount = 1;
    let retryCount = 0;

    try {
      console.log(`[SerpApiProvider Request] Searching Google Jobs via SerpAPI for ${source} (Query: "${query}")...`);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);

      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (!res.ok) {
        let errorBody = "";
        try {
          const jsonErr = await res.json();
          errorBody = jsonErr.error || jsonErr.message || "";
        } catch {
          // ignore
        }
        const errMessage = errorBody ? `SerpAPI HTTP ${res.status}: ${errorBody}` : `SerpAPI HTTP ${res.status}`;
        console.warn(`[SerpApiProvider Diagnostics] Provider: SerpAPI | Source: ${source} | Query: "${query}" | HTTP Status: ${res.status} | Error: "${errorBody}"`);
        throw { status: res.status, message: errMessage };
      }

      const data = await res.json();
      const rawJobs = data.jobs_results || [];
      const serpStatus = data.search_metadata?.status || "OK";

      console.log(`[SerpApiProvider Diagnostics] Provider: SerpAPI | Source: ${source} | Query: "${query}" | HTTP Status: ${res.status} (${serpStatus}) | Raw Results: ${rawJobs.length}`);

      if (!rawJobs || rawJobs.length === 0) {
        providerUsageManager.recordSuccess(this.name, 0);
        console.log(`[SerpApiProvider Diagnostics] Zero jobs returned for ${source} query "${query}". Reason: NO_DATA.`);
        return {
          status: "NO_DATA",
          jobs: [],
          provider: this.name,
          source,
          error: "SerpAPI returned 0 jobs (NO_DATA)",
          errorCategory: "NO_DATA",
          retryCount,
          requestCount,
        };
      }

      const mappedJobs = rawJobs.map((rj: any) => ({
        title: rj.title || "Software Engineer",
        company: rj.company_name || "Hiring Company",
        location: rj.location || location || "India",
        description: rj.description || "",
        url: rj.related_links?.[0]?.link || rj.share_link || `https://www.${siteDomain}`,
        postedDate: rj.detected_extensions?.posted_at || "Recently",
        salary: rj.detected_extensions?.salary || null,
        sourcePortal: source,
      }));

      console.log(`[SerpApiProvider Diagnostics] Successfully parsed ${mappedJobs.length} valid jobs for ${source}.`);
      providerUsageManager.recordSuccess(this.name, mappedJobs.length);
      return {
        status: "SUCCESS",
        jobs: mappedJobs,
        provider: this.name,
        source,
        retryCount,
        requestCount,
      };
    } catch (err: any) {
      const classification = classifyCrawlerError(err);
      console.warn(`[SerpApiProvider Failed] ${source}: ${classification.message}`);
      providerUsageManager.recordFailure(this.name, classification.category, classification.message);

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
