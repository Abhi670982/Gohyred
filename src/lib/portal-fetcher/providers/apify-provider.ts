import { JobPortalSource } from "../adapters/base-adapter";
import { apifyActors, checkApifyAccountQuota } from "../../apify-config";
import { runApifyActor } from "../../apify-runner";
import { classifyCrawlerError } from "../error-classifier";
import { JobProvider, JobProviderFetchParams, JobProviderResult } from "./job-provider.interface";
import { providerUsageManager } from "../provider-usage-manager";

export class ApifyProvider implements JobProvider {
  readonly name = "Apify";

  supportsSource(source: JobPortalSource): boolean {
    return source === "linkedin" || source === "naukri" || source === "indeed" || source === "wellfound" || source === "foundit";
  }

  async fetchJobs(params: JobProviderFetchParams): Promise<JobProviderResult> {
    const { source, keywords, location, page } = params;
    const keywordStr = keywords.join(" ");

    // Central usage & circuit breaker check
    const check = providerUsageManager.canUseProvider(this.name, source, keywordStr, location || "India", page);
    if (!check.allowed) {
      console.log(`[ApifyProvider Usage Blocked] ${source} -> ${check.reason}`);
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

    const token = process.env.APIFY_TOKEN || process.env.APIFY_API_TOKEN || "";
    
    // Lightweight 0-compute-cost preflight check
    const preflight = await checkApifyAccountQuota(token);
    if (!preflight.valid) {
      console.warn(`[ApifyProvider Preflight Blocked] Skipping Actor launch for ${source}: ${preflight.error} (Category: ${preflight.errorCategory})`);
      const statusCat = preflight.errorCategory === "ACCOUNT_LIMIT" ? "QUOTA_EXHAUSTED" : preflight.errorCategory === "AUTH_ERROR" ? "AUTH_ERROR" : "DISABLED";
      providerUsageManager.setProviderCanonicalStatus(this.name, statusCat as any, preflight.error || "Preflight failed");
      providerUsageManager.recordFailure(this.name, preflight.errorCategory || "ACCOUNT_LIMIT", preflight.error || "Preflight failed");
      return {
        status: "FAILED",
        jobs: [],
        provider: this.name,
        source,
        error: preflight.error || "Apify account preflight verification failed",
        errorCategory: preflight.errorCategory || "ACCOUNT_LIMIT",
        retryCount: 0,
        requestCount: 0,
        skipped: true,
        skipReason: preflight.errorCategory,
      };
    }

    const actorId = apifyActors[source as keyof typeof apifyActors];

    if (!actorId) {
      providerUsageManager.recordFailure(this.name, "NOT_FOUND", `No Apify actor configured for ${source}`);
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

    let input: Record<string, any> = {};

    if (source === "linkedin") {
      input = { search: keywordStr, location: location || "India", maxItems: 30, page };
    } else if (source === "indeed") {
      input = { position: keywordStr, location: location || "India", maxItems: 30 };
    } else if (source === "naukri") {
      input = { keyword: keywordStr, location: location || "India", maxItems: 30 };
    } else if (source === "wellfound") {
      input = { keyword: keywordStr, maxItems: 30 };
    } else if (source === "foundit") {
      input = { keyword: keywordStr, location: location || "India", maxItems: 30 };
    }

    providerUsageManager.markFingerprintRequested(this.name, source, keywordStr, location || "India", page);
    providerUsageManager.recordAttempt(this.name, 0);
    let requestCount = 1;
    let retryCount = 0;

    try {
      console.log(`[ApifyProvider] Launching Actor "${actorId}" for ${source} (Query: "${keywordStr}", Page: ${page})...`);
      const rawJobs = await runApifyActor(actorId, input, 45000, 2);

      if (!rawJobs || rawJobs.length === 0) {
        providerUsageManager.recordSuccess(this.name, 0);
        return {
          status: "NO_DATA",
          jobs: [],
          provider: this.name,
          source,
          retryCount,
          requestCount,
        };
      }

      providerUsageManager.recordSuccess(this.name, rawJobs.length);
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
