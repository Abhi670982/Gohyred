/**
 * Startup Radar — Google Places (New) Company Location Resolver
 *
 * Uses the Google Places Text Search (New) API to find a company's physical
 * Delhi NCR office. This module is server-side ONLY and is called exclusively
 * from the background enrichment drain — never on map interactions, never on
 * API requests serving users, never in the browser bundle.
 *
 * HARD INVARIANTS:
 *   - API key comes ONLY from GOOGLE_PLACES_API_KEY env var (server-side).
 *     It is NEVER exposed via NEXT_PUBLIC_* or sent to the browser.
 *   - At most 2 Text Search requests per company per enrichment attempt.
 *   - Zero requests for companies that already have a verified location.
 *   - Zero requests for ADMIN_RESOLVED companies.
 *   - Negative results are Redis-cached to prevent repeated hammering.
 *   - Positive results (MEDIUM/HIGH confidence) are cached for 30 days.
 *   - Every candidate is scored deterministically before being trusted.
 *   - No candidate is accepted with score < 60 (low confidence threshold).
 *   - No fake coordinates. No city centroids. Null = honest null.
 *
 * CONFIDENCE SCORING:
 *   +40 strong company-name token match (≥60% significant tokens found in result)
 *   +20 known NCR city matches the result city
 *   +15 India country confirmed
 *   +15 official website/domain match
 *   +10 business/establishment place type (not residential/park/generic)
 *   ─────────────────────────────────────────────────────────────────────
 *   80–100 → HIGH_CONFIDENCE  → automatic verification eligible
 *   60–79  → MEDIUM_CONFIDENCE → queued for Admin Review (not auto-Radar)
 *   < 60   → LOW_CONFIDENCE   → rejected, continue fallback
 *
 * FALLBACK POSITION in the enrichment chain:
 *   1. Admin-resolved / existing verified location   ← checked before this runs
 *   2. Existing website/ATS discovery               ← checked before this runs
 *   3. **Google Places (this module)**               ← here
 *   4. Admin manual review                          ← if this returns null
 */

if (typeof window !== "undefined") {
  throw new Error("[GooglePlaces] This module must only be imported server-side.");
}

import { createHash } from "node:crypto";
import { getRedisClient } from "../redis";
import {
  canonicalNcrCity,
  isIndiaCountry,
  normalizeAddressForKey,
  significantCompanyTokens,
} from "./address";
import { isWithinDelhiNcr } from "./location-registry";
import type { DiscoveredOffice } from "./location-registry";

// ── Configuration ────────────────────────────────────────────────────────

const PLACES_BASE = "https://places.googleapis.com/v1/places:searchText";
const TIMEOUT_MS = 10_000;
const RATE_LIMIT_MS = 500; // conservative: 2 requests/s max

// Cache TTLs
const POSITIVE_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const NEGATIVE_TTL_SECONDS = 7 * 24 * 60 * 60;  // 7 days (company may move)

const CACHE_PREFIX = "startup_radar:gplaces:v1:";

// ── Confidence thresholds ────────────────────────────────────────────────

export const HIGH_CONFIDENCE = 80;
export const MEDIUM_CONFIDENCE = 60;
export const LOW_CONFIDENCE = 0; // anything below MEDIUM is rejected

// ── Rate-limit guard (module-level, shared across concurrent calls) ───────

let _lastCallTime = 0;
async function rateLimitWait(): Promise<void> {
  const elapsed = Date.now() - _lastCallTime;
  if (elapsed < RATE_LIMIT_MS) {
    await new Promise((r) => setTimeout(r, RATE_LIMIT_MS - elapsed));
  }
  _lastCallTime = Date.now();
}

// ── Public result type ────────────────────────────────────────────────────

export interface GooglePlacesCandidate {
  /** Full formatted address returned by Google. */
  formattedAddress: string;
  latitude: number;
  longitude: number;
  /** Google's display name for the place. */
  displayName: string;
  /** Google Maps URL for the place. */
  googleMapsUri: string | null;
  /** Google Place ID (for diagnostics/idempotency — not used as a DB key). */
  placeId: string;
  /** Primary place type from Google (e.g. "establishment", "company"). */
  placeType: string | null;
  /** Website returned by Google for the place. */
  website: string | null;
  confidence: number;
  confidenceLabel: "HIGH" | "MEDIUM" | "LOW";
  /** Individual score components for transparency in the test script. */
  scoreBreakdown: Record<string, number>;
}

// ── Cache helpers ──────────────────────────────────────────────────────────

function cacheKey(companyName: string, city: string | null): string {
  const raw = `${companyName.toLowerCase()}:${(city ?? "").toLowerCase()}`;
  const hash = createHash("sha256").update(raw).digest("hex");
  return `${CACHE_PREFIX}${hash}`;
}

async function getCached(key: string): Promise<GooglePlacesCandidate | null | "MISS"> {
  const redis = getRedisClient();
  if (!redis) return "MISS";
  try {
    const raw = await redis.get(key);
    if (raw === null) return "MISS";
    if (raw === "") return null; // cached negative
    return JSON.parse(raw) as GooglePlacesCandidate;
  } catch {
    return "MISS";
  }
}

async function setCache(
  key: string,
  value: GooglePlacesCandidate | null
): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    const ttl = value ? POSITIVE_TTL_SECONDS : NEGATIVE_TTL_SECONDS;
    await redis.set(key, value ? JSON.stringify(value) : "", "EX", ttl);
  } catch { /* non-fatal */ }
}

// ── Confidence scoring ────────────────────────────────────────────────────

/**
 * Score a Places result against the company we're looking for.
 * All scoring is deterministic — no randomness, no fuzzy thresholds.
 */
function scorePlaceCandidate(
  place: {
    displayName?: string;
    formattedAddress?: string;
    websiteUri?: string;
    types?: string[];
  },
  companyName: string,
  knownCity: string | null,
  knownWebsite: string | null,
  isIndia: boolean
): { score: number; breakdown: Record<string, number> } {
  const breakdown: Record<string, number> = {};

  // 1. Company-name token match (+40 max)
  const queryTokens = significantCompanyTokens(companyName);
  const resultName = (place.displayName ?? "").toLowerCase();
  if (queryTokens.length > 0) {
    const matchedTokens = queryTokens.filter((t) => resultName.includes(t));
    const ratio = matchedTokens.length / queryTokens.length;
    if (ratio >= 0.8) { breakdown.nameMatch = 40; }
    else if (ratio >= 0.6) { breakdown.nameMatch = 25; }
    else if (ratio >= 0.4) { breakdown.nameMatch = 10; }
    else { breakdown.nameMatch = 0; }
  } else {
    // No significant tokens (very generic name) — give minimal partial credit
    breakdown.nameMatch = 5;
  }

  // Hard reject: if the result name contains a different major brand/company
  // that is clearly not the company being searched (e.g. "Tata Consultancy"
  // when searching "PhonePe"). Use a simple exclusion: if queryTokens are
  // non-empty and NONE match the result name at all, zero out name score.
  if (queryTokens.length >= 2 && breakdown.nameMatch === 0) {
    breakdown.nameMatch = -20; // actively wrong result
  }

  // 2. Known NCR city match (+20)
  const addr = (place.formattedAddress ?? "").toLowerCase();
  const resultCity = canonicalNcrCity(addr);
  const expectedCity = canonicalNcrCity(knownCity ?? "");
  if (resultCity && expectedCity && resultCity === expectedCity) {
    breakdown.cityMatch = 20;
  } else if (resultCity && !expectedCity) {
    // We didn't know the city — any NCR city is positive signal
    breakdown.cityMatch = 10;
  } else if (resultCity && expectedCity && resultCity !== expectedCity) {
    // Different NCR city — mild penalty (still India, still NCR, just different city)
    breakdown.cityMatch = 5;
  } else {
    breakdown.cityMatch = 0;
  }

  // 3. India country (+15)
  breakdown.indiaMatch = isIndia ? 15 : -30; // outside India is a hard negative

  // 4. Website/domain match (+15)
  if (knownWebsite && place.websiteUri) {
    try {
      const knownHost = new URL(knownWebsite).hostname.replace(/^www\./, "");
      const resultHost = new URL(place.websiteUri).hostname.replace(/^www\./, "");
      breakdown.websiteMatch = (knownHost === resultHost || resultHost.includes(knownHost) || knownHost.includes(resultHost)) ? 15 : 0;
    } catch {
      breakdown.websiteMatch = 0;
    }
  } else {
    breakdown.websiteMatch = 0;
  }

  // 5. Business/establishment type (+10)
  const types = (place.types ?? []).map((t) => t.toLowerCase());
  const GOOD_TYPES = new Set(["establishment", "point_of_interest", "office", "corporate_office", "software_company", "technology_company", "business_center", "company"]);
  const BAD_TYPES = new Set(["park", "natural_feature", "route", "political", "administrative_area", "locality", "sublocality", "postal_code", "country"]);
  if (types.some((t) => GOOD_TYPES.has(t))) {
    breakdown.placeType = 10;
  } else if (types.some((t) => BAD_TYPES.has(t))) {
    breakdown.placeType = -10;
  } else {
    breakdown.placeType = 0;
  }

  const score = Object.values(breakdown).reduce((a, b) => a + b, 0);
  return { score: Math.max(0, Math.min(100, score)), breakdown };
}

// ── Places Text Search (New) API call ────────────────────────────────────

interface PlacesTextSearchResult {
  places?: Array<{
    id?: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    location?: { latitude?: number; longitude?: number };
    types?: string[];
    websiteUri?: string;
    googleMapsUri?: string;
    primaryType?: string;
  }>;
}

async function callPlacesTextSearch(
  query: string,
  apiKey: string
): Promise<PlacesTextSearchResult | null> {
  await rateLimitWait();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const resp = await fetch(PLACES_BASE, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        // Only request the fields we use — minimises billing cost.
        "X-Goog-FieldMask": [
          "places.id",
          "places.displayName",
          "places.formattedAddress",
          "places.location",
          "places.types",
          "places.websiteUri",
          "places.googleMapsUri",
          "places.primaryType",
        ].join(","),
      },
      body: JSON.stringify({
        textQuery: query,
        maxResultCount: 5,
        languageCode: "en",
        // Bias results toward India without hard-restricting to it.
        locationBias: {
          circle: {
            center: { latitude: 28.6139, longitude: 77.2090 }, // Delhi centroid
            radius: 200_000, // 200 km — covers all of NCR + surrounding
          },
        },
      }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!resp.ok) {
      console.warn(`[GooglePlaces] HTTP ${resp.status} for query "${query.slice(0, 60)}"`);
      return null;
    }

    return (await resp.json()) as PlacesTextSearchResult;
  } catch (err: any) {
    clearTimeout(timeout);
    if (err.name === "AbortError") {
      console.warn(`[GooglePlaces] Timeout for "${query.slice(0, 60)}"`);
    } else {
      console.warn(`[GooglePlaces] Error: ${err.message || err}`);
    }
    return null;
  }
}

// ── Public resolver ───────────────────────────────────────────────────────

export interface ResolveOptions {
  /** Force bypass of Redis cache (for test scripts). */
  bypassCache?: boolean;
  /** Capture stats for test reporting. */
  stats?: {
    apiCallsMade: number;
    cacheHit: boolean;
    queriesAttempted: string[];
  };
}

/**
 * Resolve a company's Delhi NCR physical location using Google Places (New).
 *
 * Returns the best verified candidate (score ≥ MEDIUM_CONFIDENCE) or null.
 * The caller decides what to do with MEDIUM vs HIGH confidence results.
 *
 * This function is the single entry point — it handles caching, rate-limiting,
 * query construction, scoring, and NCR/India validation.
 */
export async function resolveCompanyViaGooglePlaces(
  companyName: string,
  knownCity: string | null,
  knownWebsite: string | null,
  options: ResolveOptions = {}
): Promise<GooglePlacesCandidate | null> {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) return null; // provider not configured — silent skip

  const key = cacheKey(companyName, knownCity);

  // Cache check
  if (!options.bypassCache) {
    const cached = await getCached(key);
    if (cached !== "MISS") {
      if (options.stats) { options.stats.cacheHit = true; }
      return cached; // may be null (cached negative)
    }
  }

  if (options.stats) { options.stats.cacheHit = false; }

  // Build 1–2 query variants: city-qualified first, then bare company name.
  const queries: string[] = [];
  const ncrCity = canonicalNcrCity(knownCity ?? "");
  if (ncrCity && ncrCity !== "Delhi NCR") {
    queries.push(`${companyName} ${ncrCity}`);
  } else if (ncrCity === "Delhi NCR" || !ncrCity) {
    // Try both Delhi and Gurugram as the most common NCR office cities
    queries.push(`${companyName} Delhi NCR`);
  }
  // Second query: just the name (catches companies whose local name differs)
  queries.push(companyName);

  let bestCandidate: GooglePlacesCandidate | null = null;
  let bestScore = -1;

  for (const query of queries) {
    if (options.stats) {
      options.stats.apiCallsMade++;
      options.stats.queriesAttempted.push(query);
    }

    const result = await callPlacesTextSearch(query, apiKey);
    if (!result?.places?.length) continue;

    for (const place of result.places) {
      const lat = place.location?.latitude;
      const lng = place.location?.longitude;
      if (!lat || !lng) continue;

      // India check: the formatted address must reference India.
      const addr = place.formattedAddress ?? "";
      const inIndia = /\bindia\b/i.test(addr) || isIndiaCountry(addr.split(",").pop()?.trim() ?? "");

      // NCR bounds check (hard gate)
      const inNcr = isWithinDelhiNcr(lat, lng);
      if (!inNcr) continue; // outside NCR — skip regardless of score

      const { score, breakdown } = scorePlaceCandidate(
        {
          displayName: place.displayName?.text,
          formattedAddress: addr,
          websiteUri: place.websiteUri,
          types: place.types,
        },
        companyName,
        knownCity,
        knownWebsite,
        inIndia
      );

      if (score > bestScore) {
        bestScore = score;
        const label: "HIGH" | "MEDIUM" | "LOW" =
          score >= HIGH_CONFIDENCE ? "HIGH"
          : score >= MEDIUM_CONFIDENCE ? "MEDIUM"
          : "LOW";
        bestCandidate = {
          formattedAddress: addr,
          latitude: lat,
          longitude: lng,
          displayName: place.displayName?.text ?? addr,
          googleMapsUri: place.googleMapsUri ?? null,
          placeId: place.id ?? "",
          placeType: place.primaryType ?? (place.types?.[0] ?? null),
          website: place.websiteUri ?? null,
          confidence: score,
          confidenceLabel: label,
          scoreBreakdown: breakdown,
        };
      }
    }

    // Stop after first query if we have a HIGH confidence result
    if (bestScore >= HIGH_CONFIDENCE) break;
  }

  // Reject LOW confidence candidates
  if (!bestCandidate || bestCandidate.confidence < MEDIUM_CONFIDENCE) {
    await setCache(key, null);
    return null;
  }

  await setCache(key, bestCandidate);
  return bestCandidate;
}

// ── Convert to DiscoveredOffice ────────────────────────────────────────────

/**
 * Convert a validated GooglePlacesCandidate into a DiscoveredOffice that
 * succeedEnrichment() can store via the existing location registry path.
 *
 * We use source=GOOGLE_PLACES and store the Google Maps URI as sourceUrl
 * for provenance. The address/city/country are parsed from the formatted
 * address returned by Google.
 */
export function googleCandidateToOffice(
  candidate: GooglePlacesCandidate,
  startupCity: string | null
): DiscoveredOffice {
  // Parse the formatted address into components.
  // Google returns: "Tower A, DLF Cyber City, Gurugram, Haryana 122002, India"
  // We treat everything before the last 2 commas as street address.
  const parts = candidate.formattedAddress.split(",").map((s) => s.trim());
  const country = parts[parts.length - 1] ?? "India";
  const regionWithPin = parts[parts.length - 2] ?? "";
  const city = canonicalNcrCity(candidate.formattedAddress) ?? startupCity ?? parts[parts.length - 3] ?? null;
  const streetParts = parts.slice(0, Math.max(1, parts.length - 3));
  const streetAddress = streetParts.join(", ") || candidate.formattedAddress;

  // Extract postal code from region field (Google often puts "Haryana 122002" there)
  const pinMatch = regionWithPin.match(/\b\d{6}\b/);
  const postalCode = pinMatch ? pinMatch[0] : null;
  const region = regionWithPin.replace(/\b\d{6}\b/g, "").trim() || null;

  return {
    streetAddress,
    address: candidate.formattedAddress,
    city,
    region,
    postalCode,
    country: isIndiaCountry(country) ? "India" : country,
    source: "GOOGLE_PLACES" as const,
    sourceUrl: candidate.googleMapsUri ?? `https://maps.google.com/?q=${encodeURIComponent(candidate.formattedAddress)}`,
  };
}

/** Config/status export for test scripts. */
export function getGooglePlacesConfig(): {
  enabled: boolean;
  highConfidenceThreshold: number;
  mediumConfidenceThreshold: number;
  positiveCacheDays: number;
  negativeCacheDays: number;
} {
  return {
    enabled: Boolean(process.env.GOOGLE_PLACES_API_KEY),
    highConfidenceThreshold: HIGH_CONFIDENCE,
    mediumConfidenceThreshold: MEDIUM_CONFIDENCE,
    positiveCacheDays: POSITIVE_TTL_SECONDS / 86400,
    negativeCacheDays: NEGATIVE_TTL_SECONDS / 86400,
  };
}
