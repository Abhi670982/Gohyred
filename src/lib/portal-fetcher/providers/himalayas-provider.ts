import { JobPortalSource } from "../adapters/base-adapter";
import { classifyCrawlerError } from "../error-classifier";
import { JobProvider, JobProviderFetchParams, JobProviderResult } from "./job-provider.interface";

export class HimalayasProvider implements JobProvider {
  readonly name = "Himalayas";

  supportsSource(source: JobPortalSource): boolean {
    return source === "himalayas";
  }

  async fetchJobs(params: JobProviderFetchParams): Promise<JobProviderResult> {
    const { source, keywords, page } = params;
    const requestCount = 1;
    const retryCount = 0;

    let keywordStr = keywords[0] || "Software Engineer";
    if (keywordStr.includes(" OR ")) {
      keywordStr = keywordStr.split(" OR ")[0];
    }

    const limit = 50;
    const offset = (page - 1) * limit;
    const url = `https://himalayas.app/jobs/api/search?query=${encodeURIComponent(keywordStr)}&limit=${limit}&offset=${offset}`;

    try {
      console.log(`[HimalayasProvider Request] Querying Himalayas for: "${keywordStr}" (Page: ${page}, Limit: 50)...`);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);

      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw { status: res.status, message: `Himalayas API responded with HTTP ${res.status}` };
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
      console.warn(`[HimalayasProvider Failed]: ${classification.message}`);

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
