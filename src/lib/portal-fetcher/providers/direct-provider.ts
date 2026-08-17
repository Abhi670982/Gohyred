import { JobPortalSource } from "../adapters/base-adapter";
import { classifyCrawlerError } from "../error-classifier";
import { JobProvider, JobProviderFetchParams, JobProviderResult } from "./job-provider.interface";
import { stableFallbackId } from "../utils/job-normalize";

export class DirectPortalProvider implements JobProvider {
  readonly name = "Direct";

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  supportsSource(source: JobPortalSource): boolean {
    return true; // Supports all portals as a direct/API fallback
  }

  async fetchJobs(params: JobProviderFetchParams): Promise<JobProviderResult> {
    const { source, keywords, page } = params;
    let keywordStr = keywords[0] || "Software Engineer";
    if (keywordStr.includes(" OR ")) {
      keywordStr = keywordStr.split(" OR ")[0];
    }
    const requestCount = 1;
    const retryCount = 0;

    try {
      console.log(`[DirectPortalProvider] Fetching direct API fallback for ${source} [${keywordStr}] page ${page}...`);

      let rawJobs: any[] = [];

      if (source === "internshala") {
        const url = `https://internshala.com/api/v1/jobs/search?keyword=${encodeURIComponent(keywordStr)}&page=${page}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);

        try {
          const res = await fetch(url, {
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
              Accept: "application/json",
            },
            signal: controller.signal,
          });

          if (!res.ok) {
            throw new Error(`Internshala API responded with status: ${res.status}`);
          }

          const data = await res.json().catch(() => ({}));
          rawJobs = data.jobs || data.internships || [];
        } finally {
          clearTimeout(timer);
        }
      }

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
      console.warn(`[DirectPortalProvider Failed] ${source}: ${classification.message}`);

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
