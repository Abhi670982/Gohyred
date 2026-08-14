import crypto from "crypto";
import { parsePostedDateStrict } from "../../parse-posted-date";
import { canonicalizeUrl } from "../../url-cleaner";

/**
 * Shared adapter normalization helpers.
 *
 * The two big historical bugs this fixes:
 *   1. `String(Math.random())` source IDs → the same job got a DIFFERENT id on
 *      every crawl, breaking identity and creating duplicates.
 *   2. `new Date()` as the default posted date → crawl time was stored as the
 *      posting date.
 */

/** Deterministic fallback source ID from stable job content (never random). */
export function stableFallbackId(...parts: Array<string | null | undefined>): string {
  const key = parts.map((p) => String(p || "").toLowerCase().trim()).filter(Boolean).join("|");
  return crypto.createHash("sha256").update(`gohyred-fallback-id:${key}`).digest("hex").slice(0, 16);
}

/** Extract a stable source job ID from a job URL where the provider embeds it. */
export function extractSourceIdFromUrl(
  url: string | null | undefined,
  patterns: Array<RegExp | string>
): string | null {
  if (!url) return null;
  for (const p of patterns) {
    if (p instanceof RegExp) {
      const m = url.match(p);
      if (m && m[1]) return m[1];
    } else if (url.includes(p)) {
      // Plain string pattern: take the token right after it
      const idx = url.indexOf(p);
      const rest = url.slice(idx + p.length);
      const m = rest.match(/^[0-9A-Za-z_-]+/);
      if (m) return m[0];
    }
  }
  return null;
}

/** LinkedIn numeric job ID (e.g. from /jobs/view/slug-4440250960?...). */
export function extractLinkedInJobId(url: string | null | undefined): string | null {
  if (!url) return null;
  // Slug form: .../view/<slug>-<digits>  OR  ?currentJobId=<digits>
  const m = url.match(/view\/[^?#]*-(\d{5,})(?:[?#]|$)/);
  if (m) return m[1];
  const q = url.match(/[?&](?:currentJobId|jobId)=(\d{5,})/);
  if (q) return q[1];
  const bare = url.match(/\/jobs\/(\d{5,})(?:[?#]|$)/);
  if (bare) return bare[1];
  return null;
}

/** Indeed / Naukri / Foundit job keys often look like "abc123def" after /viewjob?jk= or /job/. */
export function extractQueryParamId(url: string | null | undefined, param: string): string | null {
  if (!url) return null;
  const m = url.match(new RegExp(`[?&]${param}=([^&#]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export interface ResolvedPostingDate {
  /** Real posting timestamp from the source, or null when unavailable. */
  date: Date | null;
  /** True when the source provided no reliable posting date. */
  isDateless: boolean;
}

/** Resolve a real posting date. NEVER defaults to crawl time. */
export function resolvePostedDate(raw: {
  postedText?: string | null;
  postedDate?: string | null;
  postedAt?: string | null;
  datePublished?: string | null;
  publishedAt?: string | null;
  createdAt?: string | null;
}): ResolvedPostingDate {
  const candidate =
    raw.postedText ||
    raw.postedDate ||
    raw.postedAt ||
    raw.datePublished ||
    raw.publishedAt ||
    raw.createdAt ||
    null;

  if (candidate) {
    const parsed = parsePostedDateStrict(String(candidate));
    if (parsed) {
      return { date: parsed, isDateless: false };
    }
  }

  return { date: null, isDateless: true };
}

/**
 * Pick the canonical URL for identity: prefer the direct apply URL, then the
 * listing URL, falling back to null. Returns the canonicalized form.
 */
export function resolveCanonicalUrl(applyUrl: string | null | undefined, sourceUrl: string | null | undefined): string | null {
  return canonicalizeUrl(applyUrl || sourceUrl);
}
