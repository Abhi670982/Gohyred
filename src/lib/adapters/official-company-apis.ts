import type { ParsedLocation, RawATSJob } from "./ats-apis";

const AMAZON_SEARCH_ENDPOINT = "https://www.amazon.jobs/en/search.json";
const AMAZON_PAGE_SIZE = 100;
const AMAZON_MAX_PAGES = 120;

export interface AmazonJobPayload {
  id?: string;
  title?: string;
  location?: string;
  city?: string;
  country_code?: string;
  job_path?: string;
  posted_date?: string;
  updated_time?: string;
  description?: string;
  basic_qualifications?: string;
  preferred_qualifications?: string;
  job_schedule_type?: string;
}

export interface AmazonSearchResponse {
  hits?: number;
  jobs?: AmazonJobPayload[];
}

export interface OfficialCompanyFetchOptions {
  fetchImpl?: typeof fetch;
  maxPages?: number;
  pageSize?: number;
}

function parseAmazonIndiaLocation(location: string, countryCode?: string): ParsedLocation {
  const normalizedLocation = location.trim();
  const lower = normalizedLocation.toLowerCase();
  const remoteEligible = lower.includes("remote") || lower.includes("anywhere");
  const city = ["bengaluru", "bangalore", "hyderabad", "mumbai", "pune", "chennai", "gurugram", "gurgaon", "noida", "delhi"]
    .find((candidate) => lower.includes(candidate));

  return {
    rawLocation: normalizedLocation,
    countryCode: String(countryCode || "").toUpperCase() === "IND" ? "IN" : "OTHER",
    city: city ? (city === "bangalore" ? "Bengaluru" : city[0].toUpperCase() + city.slice(1)) : null,
    remoteEligible,
    locationConfidence: String(countryCode || "").toUpperCase() === "IND" ? "high" : "low",
  };
}

/**
 * Fetches every publicly listed Amazon India job from Amazon's official search
 * feed. The feed supplies both the total hit count and a job-specific path,
 * allowing bounded, loop-safe pagination without an aggregator.
 */
export async function fetchAmazonIndiaJobs(
  options: OfficialCompanyFetchOptions = {}
): Promise<RawATSJob[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const pageSize = Math.min(Math.max(options.pageSize ?? AMAZON_PAGE_SIZE, 1), AMAZON_PAGE_SIZE);
  const maxPages = Math.min(Math.max(options.maxPages ?? AMAZON_MAX_PAGES, 1), AMAZON_MAX_PAGES);
  const collected: RawATSJob[] = [];
  const seenExternalIds = new Set<string>();
  let expectedHits: number | null = null;

  for (let page = 0; page < maxPages; page++) {
    const offset = page * pageSize;
    const url = new URL(AMAZON_SEARCH_ENDPOINT);
    url.searchParams.set("offset", String(offset));
    url.searchParams.set("result_limit", String(pageSize));
    url.searchParams.append("country[]", "IND");

    const response = await fetchImpl(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new Error(`Amazon Jobs API responded with HTTP ${response.status}`);
    }

    const payload = await response.json() as AmazonSearchResponse;
    const pageJobs = Array.isArray(payload.jobs) ? payload.jobs : [];
    if (expectedHits === null && Number.isFinite(payload.hits)) {
      expectedHits = Math.max(0, Number(payload.hits));
    }
    if (pageJobs.length === 0) break;

    let uniqueOnPage = 0;
    for (const job of pageJobs) {
      const externalId = String(job.id || job.job_path || "").trim();
      if (!externalId || seenExternalIds.has(externalId)) continue;
      seenExternalIds.add(externalId);
      uniqueOnPage++;

      const jobPath = String(job.job_path || "").trim();
      if (!job.title || !jobPath.startsWith("/en/jobs/")) continue;

      const jobUrl = new URL(jobPath, "https://www.amazon.jobs").toString();
      const location = String(job.location || job.city || "India");
      const parsedLocation = parseAmazonIndiaLocation(location, job.country_code);
      if (parsedLocation.countryCode !== "IN") continue;

      collected.push({
        sourceJobId: externalId,
        title: String(job.title),
        location,
        parsedLocation,
        url: jobUrl,
        postedAt: job.posted_date || job.updated_time,
        dateConfidence: job.posted_date ? "exact" : "unknown",
        jobType: job.job_schedule_type,
        _officialProvider: "amazon_jobs",
        description: [job.description, job.basic_qualifications, job.preferred_qualifications]
          .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
          .join("\n\n"),
      } as RawATSJob);
    }

    // Repeated/empty pages indicate a server-side pagination loop. Stop rather
    // than repeatedly requesting the same official page.
    if (uniqueOnPage === 0 || pageJobs.length < pageSize || (expectedHits !== null && seenExternalIds.size >= expectedHits)) {
      break;
    }
  }

  return collected;
}
