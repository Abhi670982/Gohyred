import { AbstractAdapter } from "./AbstractAdapter";
import { SmartRecruitersAdapterOptions, ATS_REQUEST_TIMEOUT_MS } from "./BaseAdapter";
import { NormalizedJob, AdapterSource } from "../types/normalizedJob";
import { parseJobLocation } from "../utils/parseLocation";
import { parsePostedDate } from "../utils/parsePostedDate";
import { normalizeEmploymentType } from "../utils/normalizeEmploymentType";
import { AdapterRegistry } from "./AdapterRegistry";
import { canonicalizeUrl } from "../url-cleaner";

export interface RawSmartRecruitersJob {
  id?: string;
  name?: string;
  location?: {
    fullLocation?: string;
    city?: string;
    country?: string;
  };
  releasedDate?: string;
  typeOfEmployment?: { label?: string };
  department?: { label?: string };
  [key: string]: unknown;
}

/**
 * Hard cap on postings collected from one SmartRecruiters board. Guards an
 * adversarially large / misreported totalFound from ballooning a fetch into an
 * unbounded number of network round-trips. When the cap is hit mid-board we
 * keep what we have and mark the fetch PARTIAL (reachable but incomplete).
 */
export const SMART_RECRUITERS_MAX_JOBS = 2000;

export class SmartRecruitersAdapter extends AbstractAdapter<SmartRecruitersAdapterOptions, RawSmartRecruitersJob> {
  readonly source: AdapterSource = "smartrecruiters";

  protected async fetchRawJobs(options: SmartRecruitersAdapterOptions): Promise<RawSmartRecruitersJob[]> {
    const results: RawSmartRecruitersJob[] = [];
    let offset = 0;
    const limit = 100;

    // Reset per fetch: a previous run's partial state must never leak into a
    // fresh crawl of the same board.
    this.healthMetrics.partial = false;

    while (results.length < SMART_RECRUITERS_MAX_JOBS) {
      const url = `https://api.smartrecruiters.com/v1/companies/${options.slug}/postings?limit=${limit}&offset=${offset}`;
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "Gohyred-CrawlEngine/1.0" },
        signal: AbortSignal.timeout(ATS_REQUEST_TIMEOUT_MS),
      });

      if (!res.ok) {
        // Reachable-then-stalled: a page error at offset > 0 means we have a
        // valid partial set. Signal PARTIAL instead of silently pretending the
        // whole board was empty (the old `break` hid real outages).
        if (results.length > 0) {
          this.healthMetrics.partial = true;
          break;
        }
        throw new Error(`SmartRecruiters API responded with HTTP ${res.status}`);
      }

      const data = await res.json();
      if (!data || !Array.isArray(data.content)) {
        if (results.length > 0) {
          this.healthMetrics.partial = true;
          break;
        }
        throw new Error(`SmartRecruiters API returned a malformed payload`);
      }

      if (data.content.length === 0) break;

      results.push(...data.content);

      if (results.length >= SMART_RECRUITERS_MAX_JOBS) {
        // Cap reached with more pages possibly pending — record as partial.
        this.healthMetrics.partial = true;
        break;
      }

      if (data.content.length < limit) break;

      offset += limit;

      // Drive pagination off the provider's own total when available, so the
      // "next page exists" decision is exact (not a 500-page blind walk).
      const totalFound =
        typeof data.pagination?.totalFound === "number"
          ? data.pagination.totalFound
          : typeof data.totalFound === "number"
            ? data.totalFound
            : undefined;
      if (typeof totalFound === "number" && offset >= totalFound) break;
    }

    return results;
  }

  protected normalizeRawJob(raw: RawSmartRecruitersJob, options: SmartRecruitersAdapterOptions): NormalizedJob | null {
    if (!raw || !raw.name) return null;

    const title = String(raw.name).trim();
    const company = options.companyName;
    const rawLoc = raw.location?.fullLocation || raw.location?.city || "Remote";
    const { location, isIndiaMatch } = parseJobLocation(rawLoc, raw.location?.country);

    if (!isIndiaMatch) {
      return null;
    }

    const sourceJobId = raw.id ? String(raw.id) : "";
    const id = sourceJobId ? `smartrecruiters-${options.slug}-${sourceJobId}` : "";
    const rawUrl = `https://jobs.smartrecruiters.com/${options.slug}/${sourceJobId}`;
    const applyUrl = canonicalizeUrl(rawUrl) || rawUrl;
    const dateResult = parsePostedDate(raw.releasedDate);
    const department = raw.department?.label;

    return {
      normalizationVersion: 1,
      id,
      title,
      company,
      location,
      postedAt: dateResult.date,
      applyUrl,
      description: `${title} at ${company}. Location: ${rawLoc}`,
      employmentType: normalizeEmploymentType(raw.typeOfEmployment?.label, title),
      department,
      source: this.source,
      metadata: {
        sourceJobId,
        dateConfidence: dateResult.confidence,
        department,
        providerRawPayload: raw as Record<string, unknown>,
      },
    };
  }
}

// Self-register SmartRecruiters adapter instance
const smartRecruitersAdapter = new SmartRecruitersAdapter();
AdapterRegistry.register(smartRecruitersAdapter);
