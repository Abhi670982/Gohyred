import { JobPortalSource } from "../adapters/base-adapter";
import { classifyCrawlerError } from "../error-classifier";
import { JobProvider, JobProviderFetchParams, JobProviderResult } from "./job-provider.interface";
import { isAuthorizedCrawlerExecution } from "../crawler";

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
    let siteDomain = "";
    if (source === "linkedin") siteDomain = "linkedin.com";
    else if (source === "naukri") siteDomain = "naukri.com";
    else if (source === "indeed") siteDomain = "indeed.com";
    else if (source === "foundit") siteDomain = "foundit.in";
    else if (source === "internshala") siteDomain = "internshala.com";

    const query = siteDomain ? `${keywordStr} via ${source}` : keywordStr;
    const startOffset = (page - 1) * 10;

    let requestCount = 0;
    let retryCount = 0;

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

    const maxRetries = keys.length > 0 ? keys.length - 1 : 0;
    let currentKeyIndex = 0;

    while (true) {
      const apiKey = keys[currentKeyIndex];

      if (!apiKey) {
        return {
          status: "FAILED",
          jobs: [],
          provider: this.name,
          source,
          error: "SERPAPI_KEY environment variable is missing or empty",
          errorCategory: "AUTH_ERROR",
          retryCount,
          requestCount,
        };
      }

      const url = `https://serpapi.com/search.json?engine=google_jobs&q=${encodeURIComponent(query)}&location=${encodeURIComponent(location || "Worldwide")}&start=${startOffset}&chips=date_posted:today&api_key=${apiKey}`;
      requestCount++;

      try {
        console.log(`[SerpApiProvider Request] Searching Google Jobs via SerpAPI for ${source} (Query: "${query}", Key Index: ${currentKeyIndex})...`);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);

        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);

        if (!res.ok) {
          let errorBody = "";
          try {
            const jsonErr = await res.json();
            errorBody = jsonErr.error || jsonErr.message || "";
          } catch {}

          const errMessage = errorBody ? `SerpAPI HTTP ${res.status}: ${errorBody}` : `SerpAPI HTTP ${res.status}`;
          
          if ((res.status === 429 || res.status === 402 || errMessage.toLowerCase().includes("run out of searches") || errMessage.toLowerCase().includes("quota")) && currentKeyIndex < keys.length - 1 && retryCount < maxRetries) {
            currentKeyIndex++;
            console.warn(`[SerpApiProvider Rotate] Key index ${currentKeyIndex - 1} hit quota/rate limit. Rotating to key index ${currentKeyIndex}...`);
            retryCount++;
            continue;
          }

          throw { status: res.status, message: errMessage };
        }

        const data = await res.json();
        const rawJobs = data.jobs_results || [];

        if (!rawJobs || rawJobs.length === 0) {
          return {
            status: "NO_DATA",
            jobs: [],
            provider: this.name,
            source,
            retryCount,
            requestCount,
          };
        }

        const mappedJobs = rawJobs.map((rj: any) => ({
          title: rj.title || "Software Engineer",
          company: rj.company_name || "Hiring Company",
          location: rj.location || location || "Worldwide",
          description: rj.description || "",
          url: rj.apply_options?.[0]?.link || rj.related_links?.[0]?.link || rj.share_link || `https://www.${siteDomain}`,
          postedDate: rj.detected_extensions?.posted_at || "Recently",
          salary: rj.detected_extensions?.salary || null,
          sourcePortal: source,
        }));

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
        
        if (classification.category === "RATE_LIMITED" && currentKeyIndex < keys.length - 1 && retryCount < maxRetries) {
          currentKeyIndex++;
          console.warn(`[SerpApiProvider Rotate Catch] Key index ${currentKeyIndex - 1} rate limited. Rotating to index ${currentKeyIndex}...`);
          retryCount++;
          continue;
        }

        console.warn(`[SerpApiProvider Failed] ${source}: ${classification.message}`);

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
}
