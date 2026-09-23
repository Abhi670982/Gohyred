import { AbstractAdapter } from "./AbstractAdapter";
import { BreezyAdapterOptions, ATS_REQUEST_TIMEOUT_MS } from "./BaseAdapter";
import { NormalizedJob, AdapterSource } from "../types/normalizedJob";
import { parseJobLocation } from "../utils/parseLocation";
import { parsePostedDate } from "../utils/parsePostedDate";
import { normalizeEmploymentType } from "../utils/normalizeEmploymentType";
import { AdapterRegistry } from "./AdapterRegistry";
import { canonicalizeUrl } from "../url-cleaner";

export interface RawBreezyJob {
  id?: string;
  friendly_id?: string;
  name?: string;
  url?: string;
  published_date?: string;
  type?: { id?: string; name?: string };
  location?: {
    city?: string;
    state?: { name?: string; code?: string };
    country?: { name?: string; code?: string };
    name?: string;
    is_remote?: boolean;
  };
  department?: string;
  salary?: string;
  [key: string]: unknown;
}

export class BreezyAdapter extends AbstractAdapter<BreezyAdapterOptions, RawBreezyJob> {
  readonly source: AdapterSource = "breezy";

  protected async fetchRawJobs(options: BreezyAdapterOptions): Promise<RawBreezyJob[]> {
    const url = `https://` + options.slug + `.breezy.hr/json`;
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "Gohyred-CrawlEngine/1.0" },
      signal: AbortSignal.timeout(ATS_REQUEST_TIMEOUT_MS),
    });

    if (!res.ok) {
      throw new Error(`Breezy API responded with HTTP ${res.status}`);
    }

    const data = await res.json();
    if (!data || !Array.isArray(data)) {
      throw new Error("Breezy API returned a malformed payload (expected a JSON array)");
    }

    return data;
  }

  protected normalizeRawJob(raw: RawBreezyJob, options: BreezyAdapterOptions): NormalizedJob | null {
    if (!raw || !raw.name) return null;

    const title = String(raw.name).trim();
    const company = options.companyName;
    
    const rawLoc = raw.location?.name || "Remote";
    const { location, isIndiaMatch } = parseJobLocation(rawLoc);

    if (!isIndiaMatch) {
      return null;
    }

    const sourceJobId = raw.id || raw.friendly_id || "";
    const id = sourceJobId ? `breezy-${options.slug}-${sourceJobId}` : "";
    const rawUrl = raw.url || "";
    const applyUrl = canonicalizeUrl(rawUrl) || rawUrl;
    const dateResult = parsePostedDate(raw.published_date);
    const department = raw.department ? String(raw.department) : undefined;

    return {
      normalizationVersion: 1,
      id,
      title,
      company,
      location: {
        ...location,
        remoteType: raw.location?.is_remote ? "remote" : location.remoteType,
      },
      postedAt: dateResult.date,
      applyUrl,
      description: `${title} at ${company}. Location: ${rawLoc}. Department: ${department || "General"}`,
      employmentType: normalizeEmploymentType(raw.type?.name, title),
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

// Self-register Breezy adapter
const breezyAdapter = new BreezyAdapter();
AdapterRegistry.register(breezyAdapter);
