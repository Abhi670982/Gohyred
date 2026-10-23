import { JobPortalSource } from "../adapters/base-adapter";
import { apifyActors } from "../../apify-config";
import { runApifyActor } from "../../apify-runner";
import { classifyCrawlerError } from "../error-classifier";
import { JobProvider, JobProviderFetchParams, JobProviderResult } from "./job-provider.interface";

export class ApifyProvider implements JobProvider {
  readonly name = "Apify";

  supportsSource(source: JobPortalSource): boolean {
    return source === "linkedin" || source === "naukri" || source === "indeed" || source === "wellfound" || source === "foundit";
  }

  async fetchJobs(params: JobProviderFetchParams): Promise<JobProviderResult> {
    const { source, keywords, location, page } = params;
    const actorId = apifyActors[source as keyof typeof apifyActors];

    if (!actorId) {
      return {
        status: "FAILED",
        jobs: [],
        provider: this.name,
        source,
        error: `No Apify actor configured for ${source}`,
        errorCategory: "NOT_FOUND",
        retryCount: 0,
        requestCount: 0,
      };
    }

    const keywordStr = keywords.join(" ");
    let input: Record<string, any> = {};

    if (source === "linkedin") {
      input = { search: keywordStr, location: location || "Worldwide", maxItems: 30, page };
    } else if (source === "indeed") {
      input = { position: keywordStr, location: location || "Worldwide", maxItems: 30 };
    } else if (source === "naukri") {
      const naukriUrl = `https://www.naukri.com/${encodeURIComponent(keywordStr.toLowerCase().replace(/[^a-z0-9]+/g, "-"))}-jobs-in-india`;
      input = { urls: [naukriUrl], maxJobs: 30 };
    } else if (source === "wellfound") {
      input = { keyword: keywordStr, maxItems: 30 };
    } else if (source === "foundit") {
      const founditUrl = `https://www.foundit.in/seeker/job-search?query=${encodeURIComponent(keywordStr)}&locations=${encodeURIComponent(location || "Worldwide")}`;
      input = { searchUrl: founditUrl, maxJobs: 30 };
    }

    const requestCount = 1;
    const retryCount = 0;

    try {
      console.log(`[ApifyProvider] Launching Actor "${actorId}" for ${source} (Query: "${keywordStr}", Page: ${page})...`);
      const rawJobs = await runApifyActor(actorId, input, 45000, 2);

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
      console.warn(`[ApifyProvider Failed] ${source} Actor "${actorId}": ${classification.message} (Category: ${classification.category})`);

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
