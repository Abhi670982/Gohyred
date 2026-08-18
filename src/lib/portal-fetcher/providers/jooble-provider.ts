import { JobPortalSource } from "../adapters/base-adapter";
import { classifyCrawlerError } from "../error-classifier";
import { JobProvider, JobProviderFetchParams, JobProviderResult } from "./job-provider.interface";

export class JoobleProvider implements JobProvider {
  readonly name = "Jooble";

  supportsSource(source: JobPortalSource): boolean {
    return source === "jooble";
  }

  async fetchJobs(params: JobProviderFetchParams): Promise<JobProviderResult> {
    const { source, keywords, location, page } = params;
    const apiKey = process.env.JOOBLE_API_KEY || "";
    const requestCount = 1;
    const retryCount = 0;

    if (!apiKey) {
      console.warn("[JoobleProvider] JOOBLE_API_KEY is not configured in .env");
      return {
        status: "FAILED",
        jobs: [],
        provider: this.name,
        source,
        error: "JOOBLE_API_KEY is not configured",
        errorCategory: "AUTH_ERROR",
        retryCount,
        requestCount,
      };
    }

    let keywordStr = keywords[0] || "Software Engineer";
    if (keywordStr.includes(" OR ")) {
      keywordStr = keywordStr.split(" OR ")[0];
    }

    const url = `https://jooble.org/api/${apiKey}`;
    
    try {
      console.log(`[JoobleProvider Request] Querying Jooble for: "${keywordStr}" in ${location || "India"} (Page: ${page}, Limit: 100)...`);
      
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);

      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          keywords: keywordStr,
          location: location || "India",
          page: String(page),
          ResultOnPage: "100",
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw { status: res.status, message: `Jooble API responded with HTTP ${res.status}` };
      }

      const data = await res.json();
      const rawJobs = data.jobs || [];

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
      console.warn(`[JoobleProvider Failed]: ${classification.message}`);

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
