import { AbstractAdapter } from "./AbstractAdapter";
import { WorkableAdapterOptions, ATS_REQUEST_TIMEOUT_MS } from "./BaseAdapter";
import { NormalizedJob, AdapterSource } from "../types/normalizedJob";
import { parseJobLocation } from "../utils/parseLocation";
import { parsePostedDate } from "../utils/parsePostedDate";
import { normalizeEmploymentType } from "../utils/normalizeEmploymentType";
import { AdapterRegistry } from "./AdapterRegistry";
import { canonicalizeUrl } from "../url-cleaner";

export interface RawWorkableJob {
  title?: string;
  shortcode?: string;
  employment_type?: string;
  telecommuting?: boolean;
  department?: string;
  url?: string;
  shortlink?: string;
  application_url?: string;
  published_on?: string;
  created_at?: string;
  country?: string;
  city?: string;
  state?: string;
  experience?: string;
  [key: string]: unknown;
}

export class WorkableAdapter extends AbstractAdapter<WorkableAdapterOptions, RawWorkableJob> {
  readonly source: AdapterSource = "workable";

  protected async fetchRawJobs(options: WorkableAdapterOptions): Promise<RawWorkableJob[]> {
    const url = `https://apply.workable.com/api/v1/widget/accounts/${options.slug}`;
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "Gohyred-CrawlEngine/1.0" },
      signal: AbortSignal.timeout(ATS_REQUEST_TIMEOUT_MS),
    });

    if (!res.ok) {
      throw new Error(`Workable API responded with HTTP ${res.status}`);
    }

    const data = await res.json();
    if (!data || !Array.isArray(data.jobs)) {
      throw new Error("Workable API returned a malformed payload (expected { jobs: [...] })");
    }

    return data.jobs;
  }

  protected normalizeRawJob(raw: RawWorkableJob, options: WorkableAdapterOptions): NormalizedJob | null {
    if (!raw || !raw.title) return null;

    const title = String(raw.title).trim();
    const company = options.companyName;
    
    // Join city, state, country for location parsing
    const rawLoc = [raw.city, raw.state, raw.country].filter(Boolean).join(", ") || "Remote";
    const { location, isIndiaMatch } = parseJobLocation(rawLoc);

    if (!isIndiaMatch) {
      return null;
    }

    const sourceJobId = raw.shortcode ? String(raw.shortcode) : "";
    const id = sourceJobId ? `workable-${options.slug}-${sourceJobId}` : "";
    const rawUrl = raw.application_url || raw.url || raw.shortlink || "";
    const applyUrl = canonicalizeUrl(rawUrl) || rawUrl;
    const dateResult = parsePostedDate(raw.published_on || raw.created_at);
    const department = raw.department ? String(raw.department) : undefined;

    return {
      normalizationVersion: 1,
      id,
      title,
      company,
      location: {
        ...location,
        remoteType: raw.telecommuting ? "remote" : location.remoteType,
      },
      postedAt: dateResult.date,
      applyUrl,
      description: `${title} at ${company}. Location: ${rawLoc}. Department: ${department || "General"}`,
      employmentType: normalizeEmploymentType(raw.employment_type, title),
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

// Self-register Workable adapter
const workableAdapter = new WorkableAdapter();
AdapterRegistry.register(workableAdapter);
