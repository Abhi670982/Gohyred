/**
 * Startup Radar — Discovery Candidate Normalizer
 *
 * Cleans and canonicalizes raw discovery payloads into structured
 * NormalizedCandidate objects before deduplication and database matching.
 */

import { normalizeCompanyName } from "../company-normalizer";
import { BLOCKED_DOMAINS, getCanonicalCompanyDomain } from "../company-domains";
import type { RawDiscoveryItem, NormalizedCandidate } from "./types";

const NCR_CITIES = ["Delhi", "New Delhi", "Gurugram", "Gurgaon", "Noida", "Greater Noida", "Faridabad", "Ghaziabad"];

/**
 * Normalize a website URL:
 * - ensures https:// scheme
 * - strips standard query parameters (utm_*, ref, source, fbclid, etc.)
 * - removes trailing slashes and default ports
 */
export function normalizeWebsiteUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length < 4) return null;

  try {
    const formatted = trimmed.startsWith("http://") || trimmed.startsWith("https://")
      ? trimmed
      : `https://${trimmed}`;
    const urlObj = new URL(formatted);

    // Strip common tracking search params
    const cleanParams = new URLSearchParams();
    urlObj.searchParams.forEach((value, key) => {
      if (!key.toLowerCase().startsWith("utm_") && !["ref", "source", "fbclid", "gclid"].includes(key.toLowerCase())) {
        cleanParams.append(key, value);
      }
    });
    urlObj.search = cleanParams.toString();

    let clean = urlObj.toString();
    if (clean.endsWith("/")) clean = clean.slice(0, -1);
    return clean;
  } catch {
    return null;
  }
}

/**
 * Extract a clean canonical domain from website or explicit domain string.
 */
export function extractCanonicalDomain(
  website: string | null | undefined,
  explicitDomain: string | null | undefined
): string | null {
  if (explicitDomain && typeof explicitDomain === "string") {
    const d = explicitDomain.toLowerCase().replace(/^www\./, "").trim();
    if (d && !BLOCKED_DOMAINS.has(d)) return d;
  }

  if (website) {
    try {
      const u = new URL(website.startsWith("http") ? website : `https://${website}`);
      const host = u.hostname.toLowerCase().replace(/^www\./, "").trim();
      if (host && !BLOCKED_DOMAINS.has(host)) {
        return host;
      }
    } catch {}
  }

  return null;
}

/**
 * Canonicalize city to Delhi NCR standard names.
 */
export function canonicalizeNcrCity(rawCity: string | null | undefined): string {
  if (!rawCity) return "Delhi NCR";
  const lower = rawCity.toLowerCase().trim();
  if (lower.includes("gurgaon") || lower.includes("gurugram")) return "Gurugram";
  if (lower.includes("greater noida") || lower.includes("noida")) return "Noida";
  if (lower.includes("delhi")) return "Delhi";
  if (lower.includes("faridabad")) return "Faridabad";
  if (lower.includes("ghaziabad")) return "Ghaziabad";
  return "Delhi NCR";
}

/**
 * Compute discovery confidence score (0.0 to 1.0):
 * - Baseline: 0.5 (name provided)
 * - +0.2: official website and clean domain available
 * - +0.15: specific NCR city/area provided
 * - +0.15: structured description / sector available
 */
export function calculateDiscoveryConfidence(
  name: string,
  domain: string | null,
  city: string | null,
  sector: string | null,
  description: string | null,
  sourceBaseConfidence: number = 0.8
): number {
  let score = Math.min(1.0, Math.max(0.3, sourceBaseConfidence));

  if (!domain) {
    score -= 0.2; // significant penalty if no website/domain was discovered
  }
  if (city && city !== "Delhi NCR") {
    score += 0.05;
  }
  if (description && description.length > 20) {
    score += 0.05;
  }

  return Number(Math.min(1.0, Math.max(0.1, score)).toFixed(2));
}

/**
 * Normalize a single raw discovery item into a NormalizedCandidate.
 */
export function normalizeDiscoveryItem(
  item: RawDiscoveryItem,
  sourceId: string
): NormalizedCandidate | null {
  if (!item || !item.name || typeof item.name !== "string") return null;

  const rawName = item.name.trim();
  const normalizedName = normalizeCompanyName(rawName);
  if (!normalizedName) return null;

  const cleanWebsite = normalizeWebsiteUrl(item.website);
  let domain = extractCanonicalDomain(cleanWebsite, item.domain);
  if (!domain) {
    domain = getCanonicalCompanyDomain(rawName) || null;
  }

  const city = canonicalizeNcrCity(item.city);
  const area = typeof item.area === "string" && item.area.trim() ? item.area.trim() : null;
  const address = typeof item.address === "string" && item.address.trim() ? item.address.trim() : null;
  const sector = typeof item.sector === "string" && item.sector.trim() ? item.sector.trim() : "Technology";
  const description = typeof item.description === "string" && item.description.trim() ? item.description.trim() : null;
  const logoUrl = typeof item.logoUrl === "string" && item.logoUrl.trim() ? item.logoUrl.trim() : null;
  const sourceUrl = typeof item.sourceUrl === "string" && item.sourceUrl.trim() ? item.sourceUrl.trim() : null;
  const externalSourceId = typeof item.externalSourceId === "string" && item.externalSourceId.trim() ? item.externalSourceId.trim() : null;

  const confidence = calculateDiscoveryConfidence(
    rawName,
    domain,
    city,
    sector,
    description,
    item.confidence ?? 0.8
  );

  return {
    rawName,
    normalizedName,
    rawWebsite: cleanWebsite,
    normalizedDomain: domain,
    source: sourceId,
    sourceUrl,
    externalSourceId,
    city,
    area,
    address,
    sector,
    description,
    logoUrl,
    rawMetadata: item.rawMetadata,
    discoveryConfidence: confidence,
  };
}

/** Check if a candidate contains a valid, non-empty website or domain. */
export function hasCandidateWebsite(cand: NormalizedCandidate | RawDiscoveryItem): boolean {
  const rawWebsite = "rawWebsite" in cand ? cand.rawWebsite : cand.website;
  const domain = "normalizedDomain" in cand ? cand.normalizedDomain : cand.domain;
  return Boolean(
    (rawWebsite && typeof rawWebsite === "string" && rawWebsite.trim().length > 0) ||
    (domain && typeof domain === "string" && domain.trim().length > 0)
  );
}

/** Check if a candidate contains a valid, non-empty address or area/location. */
export function hasCandidateAddress(cand: NormalizedCandidate | RawDiscoveryItem): boolean {
  const addr = cand.address;
  const area = cand.area;
  return Boolean(
    (addr && typeof addr === "string" && addr.trim().length > 0) ||
    (area && typeof area === "string" && area.trim().length > 0)
  );
}

/**
 * Computes mathematically consistent data quality metrics across candidates.
 *
 * Guaranteed relationships:
 * both + websiteOnly + addressOnly + neither === totalDiscovered
 * websitePresent === both + websiteOnly
 * addressPresent === both + addressOnly
 */
export function computeDiscoveryDataQuality(
  candidates: (NormalizedCandidate | RawDiscoveryItem)[],
  totalDiscovered: number = candidates.length
): import("./types").DiscoveryDataQualityMetrics {
  let both = 0;
  let websiteOnly = 0;
  let addressOnly = 0;
  let neither = 0;

  for (const cand of candidates) {
    const hasWeb = hasCandidateWebsite(cand);
    const hasAddr = hasCandidateAddress(cand);

    if (hasWeb && hasAddr) {
      both++;
    } else if (hasWeb && !hasAddr) {
      websiteOnly++;
    } else if (!hasWeb && hasAddr) {
      addressOnly++;
    } else {
      neither++;
    }
  }

  // Handle case where totalDiscovered is explicitly passed (e.g. including failed normalizations)
  const evaluatedCount = both + websiteOnly + addressOnly + neither;
  if (totalDiscovered > evaluatedCount) {
    neither += (totalDiscovered - evaluatedCount);
  }

  const websitePresent = both + websiteOnly;
  const addressPresent = both + addressOnly;
  const denom = totalDiscovered > 0 ? totalDiscovered : 1;

  const toPct = (count: number) => (totalDiscovered > 0 ? Number(((count / denom) * 100).toFixed(1)) : 0);

  return {
    websitePresent,
    addressPresent,
    websiteAndAddress: both,
    neitherWebsiteNorAddress: neither,
    websiteOnly,
    addressOnly,
    both,
    neither,
    websitePresentPct: toPct(websitePresent),
    addressPresentPct: toPct(addressPresent),
    bothPct: toPct(both),
    neitherPct: toPct(neither),
  };
}
