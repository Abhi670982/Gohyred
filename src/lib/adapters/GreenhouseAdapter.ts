import { AbstractAdapter } from "./AbstractAdapter";
import { GreenhouseAdapterOptions, ATS_REQUEST_TIMEOUT_MS } from "./BaseAdapter";
import { NormalizedJob, AdapterSource } from "../types/normalizedJob";
import { parseJobLocation } from "../utils/parseLocation";
import { parsePostedDate } from "../utils/parsePostedDate";
import { normalizeEmploymentType } from "../utils/normalizeEmploymentType";
import { AdapterRegistry } from "./AdapterRegistry";
import { canonicalizeUrl } from "../url-cleaner";

export interface RawGreenhouseJob {
  id?: number | string;
  title?: string;
  location?: { name?: string };
  absolute_url?: string;
  updated_at?: string;
  /** Employer-provided first publication date. Prefer over updated_at. */
  first_published?: string;
  content?: string;
  departments?: Array<{ name?: string }>;
  [key: string]: unknown;
}

/**
 * Resolves the REAL posting date for a Greenhouse job.
 *
 * Priority:
 *   1. first_published — Greenhouse reports when the job was first made public
 *      (e.g. "a month ago") — the closest thing to a true posting date.
 *   2. updated_at — fallback (may be a re-opening/modification, not the
 *      original publication).
 *   3. undefined — a genuinely absent date stays DATELESS (never a crawl-time
 *      `new Date()` fake; the 30/60-day freshness windows are driven by the
 *      resolved date, so an over-30-day first_published is still age-kept).
 */
export function resolveGreenhousePostedDate(raw: Pick<RawGreenhouseJob, "first_published" | "updated_at">): string | undefined {
  const sources = [raw?.first_published, raw?.updated_at];
  for (const candidate of sources) {
    if (typeof candidate !== "string" || !candidate.trim()) continue;
    const parsed = new Date(candidate.trim());
    if (!isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return undefined;
}

export class GreenhouseAdapter extends AbstractAdapter<GreenhouseAdapterOptions, RawGreenhouseJob> {
  readonly source: AdapterSource = "greenhouse";

  protected async fetchRawJobs(options: GreenhouseAdapterOptions): Promise<RawGreenhouseJob[]> {
    const url = `https://boards-api.greenhouse.io/v1/boards/${options.slug}/jobs?content=true`;
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "Gohyred-CrawlEngine/1.0" },
      signal: AbortSignal.timeout(ATS_REQUEST_TIMEOUT_MS),
    });

    if (!res.ok) {
      throw new Error(`Greenhouse API responded with HTTP ${res.status}`);
    }

    const data = await res.json();
    if (!data || !Array.isArray(data.jobs)) {
      throw new Error("Greenhouse API returned a malformed payload (expected { jobs: [...] })");
    }

    return data.jobs;
  }

  protected normalizeRawJob(raw: RawGreenhouseJob, options: GreenhouseAdapterOptions): NormalizedJob | null {
    if (!raw || !raw.title) return null;

    const title = String(raw.title).trim();
    const company = options.companyName;
    const rawLoc = raw.location?.name || "Remote";
    const { location, isIndiaMatch } = parseJobLocation(rawLoc);

    if (!isIndiaMatch) {
      return null;
    }

    const sourceJobId = raw.id ? String(raw.id) : "";
    const id = sourceJobId ? `greenhouse-${options.slug}-${sourceJobId}` : "";
    const rawUrl = raw.absolute_url || "";
    const applyUrl = canonicalizeUrl(rawUrl) || rawUrl;
    const dateResult = parsePostedDate(resolveGreenhousePostedDate(raw));
    const department = raw.departments && raw.departments[0] ? raw.departments[0].name : undefined;

    return {
      normalizationVersion: 1,
      id,
      title,
      company,
      location,
      postedAt: dateResult.date,
      applyUrl,
      description: raw.content || `${title} at ${company}. Location: ${rawLoc}`,
      employmentType: normalizeEmploymentType(undefined, title),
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

// Self-register Greenhouse adapter instance
const greenhouseAdapter = new GreenhouseAdapter();
AdapterRegistry.register(greenhouseAdapter);
