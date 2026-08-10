import { JobPortalSource } from "../adapters/base-adapter";
import { classifyCrawlerError } from "../error-classifier";
import { JobProvider, JobProviderFetchParams, JobProviderResult } from "./job-provider.interface";
import { providerUsageManager } from "../provider-usage-manager";

export class DirectPortalProvider implements JobProvider {
  readonly name = "Direct";

  supportsSource(source: JobPortalSource): boolean {
    return true; // Supports all portals as a direct/API fallback
  }

  async fetchJobs(params: JobProviderFetchParams): Promise<JobProviderResult> {
    const { source, keywords, location, page } = params;
    const keywordStr = keywords[0] || "Software Engineer";

    // Central usage & circuit breaker check
    const check = providerUsageManager.canUseProvider(this.name, source, keywordStr, location || "India", page);
    if (!check.allowed) {
      console.log(`[DirectPortalProvider Usage Blocked] ${source} -> ${check.reason}`);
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

    providerUsageManager.markFingerprintRequested(this.name, source, keywordStr, location || "India", page);
    providerUsageManager.recordAttempt(this.name, 0);

    let requestCount = 1;
    let retryCount = 0;

    try {
      console.log(`[DirectPortalProvider] Fetching direct API fallback for ${source} [${keywordStr}] page ${page}...`);

      let rawJobs: any[] = [];

      if (source === "internshala") {
        const url = `https://internshala.com/api/v1/jobs/search?keyword=${encodeURIComponent(keywordStr)}&page=${page}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);

        const res = await fetch(url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            Accept: "application/json",
          },
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          rawJobs = data.jobs || data.internships || [];
        }
      } else if (source === "wellfound" || source === "indeed" || source === "linkedin") {
        // Fallback to public developer job API endpoints (Jobicy / Remotive / Arbeitnow)
        const fallbackUrl = `https://jobicy.com/api/v2/remote-jobs?count=20&tag=${encodeURIComponent(keywordStr)}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);

        const res = await fetch(fallbackUrl, { signal: controller.signal });
        clearTimeout(timer);

        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          const jobsList = data.jobs || [];

          rawJobs = jobsList.map((j: any) => ({
            id: String(j.id || Math.random()),
            title: j.jobTitle || j.title || keywordStr,
            company: j.companyName || j.company || "Hiring Company",
            location: j.jobGeo || j.location || "India",
            description: j.jobDescription || j.description || "",
            url: j.url || j.jobUrl || "https://jobicy.com",
            postedDate: j.pubDate || "Recently",
            salary: j.annualSalaryMin ? `${j.annualSalaryMin} ${j.salaryCurrency || "USD"}` : null,
          }));
        }
      }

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
      console.warn(`[DirectPortalProvider Failed] ${source}: ${classification.message}`);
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
