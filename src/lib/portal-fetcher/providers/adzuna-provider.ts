import { JobPortalSource } from "../adapters/base-adapter";
import { classifyCrawlerError } from "../error-classifier";
import { JobProvider, JobProviderFetchParams, JobProviderResult } from "./job-provider.interface";

export class AdzunaProvider implements JobProvider {
  readonly name = "Adzuna";

  supportsSource(source: JobPortalSource): boolean {
    return source === "adzuna";
  }

  async fetchJobs(params: JobProviderFetchParams): Promise<JobProviderResult> {
    const { source, keywords, location, page } = params;
    const appId = process.env.ADZUNA_APP_ID || "";
    const appKey = process.env.ADZUNA_APP_KEY || process.env.ADZUNA_API_KEY || "";
    const requestCount = 1;
    const retryCount = 0;

    if (!appId || !appKey) {
      console.warn("[AdzunaProvider] ADZUNA_APP_ID or ADZUNA_APP_KEY is not configured in .env");
      return {
        status: "FAILED",
        jobs: [],
        provider: this.name,
        source,
        error: "Adzuna credentials are not configured",
        errorCategory: "AUTH_ERROR",
        retryCount,
        requestCount,
      };
    }

    let keywordStr = keywords[0] || "Software Engineer";
    if (keywordStr.includes(" OR ")) {
      keywordStr = keywordStr.split(" OR ")[0];
    }

    let countryCode = "in";
    const loc = (location || "India").toLowerCase().trim();
    if (loc.includes("united states") || loc.includes("us") || loc === "usa") {
      countryCode = "us";
    } else if (loc.includes("united kingdom") || loc.includes("uk") || loc === "gb") {
      countryCode = "gb";
    }

    const fetchWithTimeout = async (url: string, timeoutMs = 30000): Promise<Response> => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);
        return res;
      } catch (err) {
        clearTimeout(timeoutId);
        throw err;
      }
    };

    const getUrl = (cc: string) => `https://api.adzuna.com/v1/api/jobs/${cc}/search/${page}?app_id=${appId}&app_key=${appKey}&results_per_page=50&what=${encodeURIComponent(keywordStr)}`;

    try {
      let activeCountry = countryCode;
      console.log(`[AdzunaProvider Request] Querying Adzuna for: "${keywordStr}" in ${activeCountry} (Page: ${page}, Limit: 50)...`);
      let res = await fetchWithTimeout(getUrl(activeCountry));
      let data = await res.json().catch(() => ({}));

      if (data && data.exception === "AUTH_FAIL" && activeCountry === "in") {
        console.warn(`[AdzunaProvider Warning] Auth failed for country "in". Falling back to default "gb" key authorization...`);
        activeCountry = "gb";
        res = await fetchWithTimeout(getUrl(activeCountry));
        data = await res.json().catch(() => ({}));
      }
      if (data && data.exception === "AUTH_FAIL" && activeCountry === "gb") {
        console.warn(`[AdzunaProvider Warning] Auth failed for country "gb". Falling back to "us" key authorization...`);
        activeCountry = "us";
        res = await fetchWithTimeout(getUrl(activeCountry));
        data = await res.json().catch(() => ({}));
      }

      if (data && data.exception) {
        throw { status: 400, message: `Adzuna Exception: ${data.exception} - ${data.display || ""}` };
      }

      if (!res.ok) {
        throw { status: res.status, message: `Adzuna API responded with HTTP ${res.status}` };
      }

      const rawJobs = data.results || [];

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
      console.warn(`[AdzunaProvider Failed]: ${classification.message}`);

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
