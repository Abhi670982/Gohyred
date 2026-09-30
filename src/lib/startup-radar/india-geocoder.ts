/**
 * Startup Radar — India-focused Geocoding Fallback
 *
 * Called ONLY when the primary Nominatim geocoder returns null for a verified
 * Indian street-level address. Two providers are chained:
 *
 *   1. Photon (Komoot) — OSM-based, free, no API key. Uses a different OSM
 *      index and scoring than Nominatim, which resolves many Indian addresses
 *      that Nominatim misses (sector-grid addresses, transliterated names,
 *      incomplete PIN coverage).
 *
 *   2. MapmyIndia REST API — optional paid provider, industry-standard for
 *      India-specific address resolution. Only called when MAPMYINDIA_API_KEY
 *      is set AND Photon also returned null.
 *
 * HARD INVARIANTS (must never be violated):
 *   - NEVER called from the browser (server-side only).
 *   - NEVER called on Startup Radar map interaction.
 *   - NEVER called when an existing verified coordinate already exists.
 *   - NEVER called when INDIA_GEOCODER_ENABLED is not "true".
 *   - NEVER called when the stored city is demonstrably non-NCR/non-India
 *     (pre-filter gate eliminates wasted egress).
 *   - Bounded concurrency: at most MAX_CONCURRENT_REQUESTS in-flight.
 *   - Rate limited per provider.
 *   - Timeout protected.
 *   - Results are VERIFIED (India + NCR bounds + address corroboration)
 *     before returning. Rejected hits are never cached.
 *   - No fake coordinates, no city centroids, no jitter.
 *
 * DIAGNOSIS APPLIED (2026-09-08):
 *   Bug 1 — callPhoton returned the FIRST India feature even when it failed
 *            verification. Photon returns multiple features; the first is often
 *            wrong-sector. Fix: iterate all features and return the first that
 *            passes verifyFallbackResult — verification moves INSIDE the
 *            feature loop.
 *   Bug 2 — withRetry retried on empty/null results (not just network errors),
 *            causing 3× calls per address. Fix: retry ONLY on network errors
 *            (timeout / HTTP 5xx); empty results and verification failures are
 *            definitive, not transient.
 *   Bug 3 — No query simplification. Full addresses with floor/tower/company
 *            prefixes return NO FEATURES from Photon. Fix: build progressive
 *            query variants (sector+city+PIN; locality+city; sector+city) and
 *            try each in sequence with stricter type gates.
 *   Bug 4 — Non-NCR addresses (Mumbai, Bengaluru, China, Kazakhstan) reached
 *            the provider. Fix: pre-filter using the stored city field before
 *            any external call.
 */

import type { GeocodeResult } from "./geocoder";
import { validateCoordinates } from "./geocoder";
import { geocodeHitMatchesAddress, isIndiaCountry, canonicalNcrCity } from "./address";
import { isWithinDelhiNcr } from "./location-registry";

// ── Server-side guard ─────────────────────────────────────────────────────

if (typeof window !== "undefined") {
  throw new Error(
    "[IndiaGeocoder] This module must only be imported server-side."
  );
}

// ── Configuration ─────────────────────────────────────────────────────────

function isEnabled(): boolean {
  return process.env.INDIA_GEOCODER_ENABLED === "true";
}

const PHOTON_BASE = process.env.PHOTON_GEOCODER_URL || "https://photon.komoot.io";
const PHOTON_RATE_LIMIT_MS = Math.max(
  1000,
  parseInt(process.env.INDIA_GEOCODER_RATE_LIMIT_MS || "2200", 10)
);
const PHOTON_TIMEOUT_MS = 9000;

const MAPMYINDIA_BASE = "https://atlas.mapmyindia.com/api/places/geocode";
const MAPMYINDIA_RATE_LIMIT_MS = 500;
const MAPMYINDIA_TIMEOUT_MS = 8000;

const MAX_CONCURRENT_REQUESTS = 3;

// ── Photon feature type classification ────────────────────────────────────

/**
 * Photon `type` values that represent a specific place/building rather than a
 * bare road or administrative boundary. We prefer these when a simplified
 * query is used (less discriminating address text → stricter type gate).
 *
 * For the FULL original address, any non-administrative type is accepted (the
 * verifyFallbackResult + geocodeHitMatchesAddress gate is the guard).
 * For simplified queries (sector+city variants), only these types are trusted
 * to avoid accepting a road centroid as a building location.
 */
const PLACE_TYPES = new Set([
  "house",
  "locality",
  "district",
  "suburb",
  "neighbourhood",
  "hamlet",
]);

/** Types that are bare roads / admin areas — only acceptable for full-address queries. */
const ROAD_OR_ADMIN_TYPES = new Set([
  "street",
  "path",
  "road",
  "administrative",
  "city",
  "county",
  "state",
  "country",
]);

// ── Concurrency semaphore ─────────────────────────────────────────────────

let _inflight = 0;
const _waitQueue: Array<() => void> = [];

function acquireSlot(): Promise<void> {
  return new Promise((resolve) => {
    if (_inflight < MAX_CONCURRENT_REQUESTS) {
      _inflight++;
      resolve();
    } else {
      _waitQueue.push(() => { _inflight++; resolve(); });
    }
  });
}

function releaseSlot(): void {
  const next = _waitQueue.shift();
  if (next) next();
  else _inflight--;
}

// ── Per-provider rate-limit guards ────────────────────────────────────────

let _photonLastCall = 0;
let _mapmyindiaLastCall = 0;

async function waitForPhotonRateLimit(): Promise<void> {
  const elapsed = Date.now() - _photonLastCall;
  if (elapsed < PHOTON_RATE_LIMIT_MS) await sleep(PHOTON_RATE_LIMIT_MS - elapsed);
  _photonLastCall = Date.now();
}

async function waitForMapmyindiaRateLimit(): Promise<void> {
  const elapsed = Date.now() - _mapmyindiaLastCall;
  if (elapsed < MAPMYINDIA_RATE_LIMIT_MS) await sleep(MAPMYINDIA_RATE_LIMIT_MS - elapsed);
  _mapmyindiaLastCall = Date.now();
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, Math.max(0, ms)));
}

// ── Photon types ──────────────────────────────────────────────────────────

interface PhotonFeature {
  geometry: { coordinates: [number, number] }; // [lng, lat]
  properties: {
    name?: string;
    street?: string;
    housenumber?: string;
    postcode?: string;
    city?: string;
    state?: string;
    country?: string;
    countrycode?: string;
    type?: string;
  };
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

/**
 * Build a display-name string from a Photon feature compatible with
 * `geocodeHitMatchesAddress()`. Assembled in Nominatim order so the existing
 * discriminator logic works unchanged.
 */
function photonFeatureToDisplayName(f: PhotonFeature): string {
  const p = f.properties;
  const parts: string[] = [];
  if (p.housenumber) parts.push(p.housenumber);
  if (p.name && p.name !== p.street) parts.push(p.name);
  if (p.street) parts.push(p.street);
  if (p.city) parts.push(p.city);
  if (p.state) parts.push(p.state);
  if (p.postcode) parts.push(p.postcode);
  if (p.country) parts.push(p.country);
  return parts.join(", ");
}

// ── Verification gate ─────────────────────────────────────────────────────

/**
 * Verify a provider result: India (lenient — display name may not always say
 * "India"), NCR bounds, and address corroboration.
 * Returns the result unchanged when all gates pass, null otherwise.
 * A rejected hit must NOT be cached — the caller is responsible.
 */
function verifyFallbackResult(
  result: GeocodeResult,
  fullAddress: string
): GeocodeResult | null {
  // 1. Non-India country explicitly named in the display name → hard reject.
  if (result.displayName) {
    const hasOtherCountry = /\b(pakistan|bangladesh|nepal|china|sri lanka|united states|united kingdom|sweden|germany|france|australia|canada|singapore|uae|dubai|japan|korea)\b/i.test(
      result.displayName
    );
    if (hasOtherCountry) return null;
  }

  // 2. NCR bounds gate — any point outside Delhi NCR is not a Radar marker.
  if (!isWithinDelhiNcr(result.latitude, result.longitude)) return null;

  // 3. Address corroboration — prevents wrong-sector fuzzy matches.
  if (!geocodeHitMatchesAddress(result.displayName, fullAddress)) return null;

  return result;
}

// ── Pre-NCR filter ────────────────────────────────────────────────────────

/**
 * Return true when the stored city is a known NCR city OR when we cannot
 * determine the city (give benefit of the doubt — the address text itself
 * carries NCR discriminators that verifyFallbackResult will check).
 *
 * Return false when the city is demonstrably non-NCR (Mumbai, Bengaluru,
 * China, etc.) — skip the external call entirely.
 */
const NON_NCR_CITY_PATTERNS = /\b(mumbai|bangalore|bengaluru|hyderabad|chennai|kolkata|pune|ahmedabad|jaipur|surat|lucknow|kochi|chandigarh|bhopal|indore|nagpur|patna|visakhapatnam|coimbatore|vadodara|agra|varanasi|meerut|thane|navi mumbai|china|beijing|shanghai|kazakhstan|astana|singapore|dubai|london|new york|stockholm|sweden)\b/i;

export function isLikelyNonNcrCity(city: string | null | undefined): boolean {
  if (!city) return false;
  // If it's a known NCR city, it is NOT non-NCR.
  if (canonicalNcrCity(city)) return false;
  // If it matches a known non-NCR pattern, it IS non-NCR.
  return NON_NCR_CITY_PATTERNS.test(city);
}

// ── Query simplification variants ─────────────────────────────────────────

/**
 * Build a sequence of progressively simplified Photon query strings for a
 * full street-level Indian address. The original address is tried first; if
 * Photon returns no features, we try simplified variants.
 *
 * Rules:
 *   - Always try original first.
 *   - Strip leading floor/level prefix (e.g. "8th Floor, Tower A & B,").
 *   - Strip leading company-name prefix that looks like a proper noun before
 *     a building name (e.g. "Times Internet Ecstasy IT Park" → "Ecstasy IT Park").
 *   - Build a bare "Sector N, City, PIN" variant (the most reliable Photon query
 *     for Indian sector-grid offices).
 *   - Build a "Locality, City" variant stripping the PIN.
 *
 * Each variant is tagged with a `strict` flag. When strict=true, only features
 * with a PLACE_TYPE are accepted (no bare roads). When strict=false (original
 * full address), any non-admin type is accepted.
 */
export interface QueryVariant {
  query: string;
  /** When true: only accept features whose type is in PLACE_TYPES. */
  strictType: boolean;
  label: string;
}

export function buildQueryVariants(fullAddress: string): QueryVariant[] {
  const variants: QueryVariant[] = [];

  // Clean up: collapse whitespace, normalize dashes.
  const clean = fullAddress.replace(/\s*[-–]\s*/g, " ").replace(/\s{2,}/g, " ").trim();

  // Original — least strict (verification gate is the guard).
  variants.push({ query: clean, strictType: false, label: "original" });

  // Strip floor/level/wing prefix (e.g. "8th Floor, Tower D & E, ...")
  const floorStripped = clean.replace(/^\s*(?:\d+(?:st|nd|rd|th)?\s+(?:floor|level)|ground\s+floor|lower\s+ground)[^,]*,\s*/i, "");
  if (floorStripped !== clean && floorStripped.length >= 10) {
    // Still strip any remaining tower/wing prefix after floor removal.
    const towerStripped = floorStripped.replace(/^\s*tower\s+[a-z0-9&\s]+,\s*/i, "");
    const v = (towerStripped.length >= 10 ? towerStripped : floorStripped).trim();
    if (v !== clean) variants.push({ query: v, strictType: false, label: "floor-stripped" });
  }

  // Strip company-name prefix: if the address starts with a proper-noun word
  // (≥5 chars, no digits) followed by a recognizable building/location word,
  // drop the leading word(s) up to the first building/location token.
  const companyPrefixStripped = stripCompanyPrefix(clean);
  if (companyPrefixStripped && companyPrefixStripped !== clean) {
    variants.push({ query: companyPrefixStripped, strictType: false, label: "company-stripped" });
  }

  // Sector + city + PIN variant (most reliable for Indian sector-grid addresses).
  const sectorVariant = buildSectorCityVariant(clean);
  if (sectorVariant) variants.push({ query: sectorVariant, strictType: true, label: "sector-city-pin" });

  // Locality (non-sector) + city + PIN variant.
  const localityVariant = buildLocalityVariant(clean);
  if (localityVariant && localityVariant !== sectorVariant) {
    variants.push({ query: localityVariant, strictType: true, label: "locality-city" });
  }

  // Deduplicate — skip variants identical to an earlier one.
  const seen = new Set<string>();
  return variants.filter((v) => {
    const k = v.query.toLowerCase().replace(/\s+/g, " ").trim();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Strip a leading company-name token if the next segment looks like a building. */
function stripCompanyPrefix(addr: string): string | null {
  // Match: "Word(s) BuildingWord rest..."  where BuildingWord is a known
  // building/IT-park indicator.
  const BUILDING_INDICATORS = /\b(tower|towers|floor|building|park|plaza|centre|center|complex|house|block|sector|phase|plot|road|marg|nagar|vihar|cyber|dlf|embassy|world|gate|hub|square|mall|island|garden|tech)\b/i;
  const segments = addr.split(/,\s*/);
  if (segments.length < 2) return null;
  const first = segments[0].trim();
  // If the first segment already starts with a building indicator, nothing to strip.
  if (BUILDING_INDICATORS.test(first.split(/\s+/)[0])) return null;
  // If the second segment starts with a building indicator, strip the first.
  const second = segments[1].trim();
  if (BUILDING_INDICATORS.test(second.split(/\s+/)[0])) {
    return segments.slice(1).join(", ");
  }
  return null;
}

/** Build "Sector N, City, PIN" from a full address. */
function buildSectorCityVariant(addr: string): string | null {
  const sectorMatch = addr.match(/\bsector\s*[-\s]?\s*(\d{1,3}[a-z]?)\b/i);
  if (!sectorMatch) return null;
  const sectorStr = `Sector ${sectorMatch[1]}`;
  const city = extractNcrCity(addr);
  if (!city) return null;
  const pin = addr.match(/\b\d{6}\b/)?.[0] ?? null;
  const parts = [sectorStr, city];
  if (pin) parts.push(pin);
  return parts.join(", ");
}

/** Build "Locality/Area, City" from a full address (non-sector). */
function buildLocalityVariant(addr: string): string | null {
  // Extract a well-known locality/area name from the address.
  const AREA_PATTERN = /\b(udyog vihar(?:\s+phase\s+\d)?|cyber city|cyber hub|cyber greens|connaught place|nehru place|saket|vasant kunj|dwarka|rohini|pitampura|janakpuri|vikas\s*puri|vikaspuri|punjabi bagh|paschim vihar|mayur vihar|preet vihar|kalkaji|malviya nagar|patel nagar|rajouri garden|chanakyapuri|model town|shalimar bagh|shahdara|civil lines|lajpat nagar|karol bagh|jasola|okhla|mohan cooperative|dlf city|sohna road|mg road|golf course road|nh\s*\d+|national highway\s*\d+|expressway|greater kailash|green park|hauz khas|south extension|[a-z0-9\s]+(?:puri|vihar|nagar|bagh|enclave|kunj|colony|place|complex))\b/i;
  const match = addr.match(AREA_PATTERN);
  if (!match) return null;
  const locality = match[0].trim();
  const city = extractNcrCity(addr);
  if (!city) return null;
  const pin = addr.match(/\b\d{6}\b/)?.[0] ?? null;
  const parts = [locality, city];
  if (pin) parts.push(pin);
  return parts.join(", ");
}

/** Extract the canonical NCR city name from free text. */
function extractNcrCity(text: string): string | null {
  return canonicalNcrCity(text);
}

// ── Photon provider ───────────────────────────────────────────────────────

/**
 * Call Photon for ONE query and return the first India/NCR feature that
 * passes verifyFallbackResult. Verification is applied INSIDE the feature
 * loop — if the top-ranked feature is a wrong-sector match, we try the next.
 *
 * @param strictType — when true, only PLACE_TYPES features are accepted
 *                     (road/street features are skipped for simplified queries).
 */
async function callPhotonOnce(
  query: string,
  fullAddress: string,
  strictType: boolean
): Promise<{ result: GeocodeResult; transientError: boolean } | null> {
  await waitForPhotonRateLimit();

  const params = new URLSearchParams({ q: query, limit: "5", lang: "en" });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PHOTON_TIMEOUT_MS);

  try {
    const resp = await fetch(`${PHOTON_BASE}/api?${params}`, {
      headers: { "User-Agent": "GoHyred-StartupRadar/1.0 (https://gohyred.com)", Accept: "application/json" },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!resp.ok) {
      const isTransient = resp.status >= 500 || resp.status === 429;
      if (isTransient) {
        console.warn(`[IndiaGeocoder/Photon] HTTP ${resp.status} for "${query.slice(0, 60)}" — transient`);
      }
      // Signal transient so caller can decide to retry.
      return isTransient ? { result: null as any, transientError: true } : null;
    }

    const data = (await resp.json()) as PhotonResponse;
    const features = data.features || [];

    for (const feat of features) {
      const cc = (feat.properties.countrycode || "").toLowerCase();
      const country = feat.properties.country || "";
      // Must be India.
      if (cc !== "in" && !isIndiaCountry(country)) continue;

      const featureType = (feat.properties.type || "").toLowerCase();

      // Strict-type gate: for simplified queries, skip road/admin results.
      if (strictType && ROAD_OR_ADMIN_TYPES.has(featureType)) continue;

      const [lng, lat] = feat.geometry.coordinates;
      if (!validateCoordinates(lat, lng)) continue;

      const displayName = photonFeatureToDisplayName(feat);
      const result: GeocodeResult = { latitude: lat, longitude: lng, displayName, category: featureType || null };

      // Verify against the ORIGINAL full address (not the simplified query).
      const verified = verifyFallbackResult(result, fullAddress);
      if (verified) return { result: verified, transientError: false };
      // This feature failed — try the next one in the list.
    }

    // No passing feature found — not a transient error, Photon just doesn't
    // have this address indexed.
    return null;
  } catch (err: any) {
    clearTimeout(timeout);
    if (err.name === "AbortError") {
      console.warn(`[IndiaGeocoder/Photon] Timeout for "${query.slice(0, 60)}"`);
      return { result: null as any, transientError: true }; // timeout is transient
    }
    console.warn(`[IndiaGeocoder/Photon] Error: ${err.message || err}`);
    return { result: null as any, transientError: true };
  }
}

/**
 * Try the full address and then progressively simplified variants. Retry only
 * on transient network errors (timeout / HTTP 5xx) — empty results and
 * verification failures are definitive.
 *
 * Returns the first verified result across all variants, or null.
 */
async function callPhoton(
  fullAddress: string,
  onCall?: () => void
): Promise<GeocodeResult | null> {
  const variants = buildQueryVariants(fullAddress);

  for (const variant of variants) {
    let attempts = 0;
    const MAX_TRANSIENT_RETRIES = 1; // one retry on transient errors per variant

    while (attempts <= MAX_TRANSIENT_RETRIES) {
      onCall?.();
      const outcome = await callPhotonOnce(variant.query, fullAddress, variant.strictType);

      if (outcome === null) {
        // No features / no passing feature — definitive, move to next variant.
        break;
      }
      if (outcome.transientError) {
        attempts++;
        if (attempts <= MAX_TRANSIENT_RETRIES) {
          await sleep(1500 * attempts);
          continue;
        }
        // Transient error exhausted — move to next variant.
        break;
      }
      // Verified result found.
      return outcome.result;
    }
  }

  return null;
}

// ── MapmyIndia provider ───────────────────────────────────────────────────

interface MapmyIndiaResult {
  latitude: string;
  longitude: string;
  formatted_address?: string;
  eLoc?: string;
  type?: string;
}

interface MapmyIndiaResponse {
  copResults?: { suggestedLocations?: MapmyIndiaResult[] };
}

async function callMapmyIndia(
  query: string,
  onCall?: () => void
): Promise<GeocodeResult | null> {
  const apiKey = process.env.MAPMYINDIA_API_KEY;
  if (!apiKey) return null;

  await waitForMapmyindiaRateLimit();
  onCall?.();

  const params = new URLSearchParams({ address: query, itemCount: "1", bias: "1" });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MAPMYINDIA_TIMEOUT_MS);

  try {
    const resp = await fetch(`${MAPMYINDIA_BASE}?${params}`, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "User-Agent": "GoHyred-StartupRadar/1.0 (https://gohyred.com)",
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (resp.status === 401 || resp.status === 403) {
      console.error("[IndiaGeocoder/MapmyIndia] Authentication failed — check MAPMYINDIA_API_KEY");
      return null;
    }
    if (!resp.ok) {
      console.warn(`[IndiaGeocoder/MapmyIndia] HTTP ${resp.status} for "${query.slice(0, 60)}"`);
      return null;
    }

    const data = (await resp.json()) as MapmyIndiaResponse;
    const suggestions = data.copResults?.suggestedLocations;
    if (!Array.isArray(suggestions) || suggestions.length === 0) return null;

    const first = suggestions[0];
    const lat = parseFloat(first.latitude);
    const lng = parseFloat(first.longitude);
    if (!validateCoordinates(lat, lng)) return null;

    return { latitude: lat, longitude: lng, displayName: first.formatted_address || null, category: first.type || null };
  } catch (err: any) {
    clearTimeout(timeout);
    if (err.name === "AbortError") console.warn(`[IndiaGeocoder/MapmyIndia] Timeout for "${query.slice(0, 60)}"`);
    else console.warn(`[IndiaGeocoder/MapmyIndia] Error: ${err.message || err}`);
    return null;
  }
}

// ── Public API ────────────────────────────────────────────────────────────

export interface IndiaGeocoderStats {
  provider: "photon" | "mapmyindia" | null;
  fromCache: false;
  externalCallsMade: number;
  retriesUsed: number;
  rejectedByVerification: boolean;
  skippedNonNcr: boolean;
}

/**
 * Geocode a full street-level Indian address using India-focused fallback
 * providers. Called ONLY when Nominatim has already returned null.
 *
 * Pass `knownCity` (the stored StartupLocation.city) to enable the pre-NCR
 * filter — addresses for demonstrably non-NCR cities (Mumbai, Bengaluru,
 * China, …) are rejected immediately with zero external calls.
 *
 * @returns Verified GeocodeResult (India, NCR, corroborated), or null.
 */
export async function geocodeAddressIndia(
  fullAddress: string,
  stats?: Partial<IndiaGeocoderStats>,
  knownCity?: string | null
): Promise<GeocodeResult | null> {
  if (!isEnabled()) return null;

  const query = (fullAddress || "").trim().replace(/\s+/g, " ");
  if (query.length < 8) return null;

  // ── Pre-filter: skip demonstrably non-NCR cities ──────────────────────
  if (isLikelyNonNcrCity(knownCity)) {
    if (stats) { stats.skippedNonNcr = true; stats.externalCallsMade = 0; stats.retriesUsed = 0; }
    return null;
  }

  await acquireSlot();
  try {
    let externalCalls = 0;
    const transientRetries = 0;
    const onCall = () => { externalCalls++; };

    // ── Provider 1: Photon ──────────────────────────────────────────────
    const photonResult = await callPhoton(fullAddress, onCall);

    if (photonResult) {
      if (stats) {
        stats.provider = "photon";
        stats.externalCallsMade = externalCalls;
        stats.retriesUsed = transientRetries;
        stats.rejectedByVerification = false;
        stats.skippedNonNcr = false;
      }
      return photonResult;
    }

    // ── Provider 2: MapmyIndia (if key available) ───────────────────────
    if (!process.env.MAPMYINDIA_API_KEY) {
      if (stats) {
        stats.provider = null;
        stats.externalCallsMade = externalCalls;
        stats.retriesUsed = transientRetries;
        stats.skippedNonNcr = false;
      }
      return null;
    }

    const mmiResult = await callMapmyIndia(fullAddress, onCall);
    if (mmiResult) {
      const verified = verifyFallbackResult(mmiResult, fullAddress);
      if (verified) {
        if (stats) {
          stats.provider = "mapmyindia";
          stats.externalCallsMade = externalCalls;
          stats.retriesUsed = transientRetries;
          stats.rejectedByVerification = false;
          stats.skippedNonNcr = false;
        }
        return verified;
      }
      if (stats) stats.rejectedByVerification = true;
    }

    if (stats) {
      stats.provider = null;
      stats.externalCallsMade = externalCalls;
      stats.retriesUsed = transientRetries;
      stats.skippedNonNcr = false;
    }
    return null;
  } finally {
    releaseSlot();
  }
}

export function getIndiaGeocoderInflight(): number { return _inflight; }

export function getIndiaGeocoderConfig(): {
  enabled: boolean;
  photonBase: string;
  photonRateLimitMs: number;
  mapmyindiaConfigured: boolean;
  maxConcurrent: number;
} {
  return {
    enabled: isEnabled(),
    photonBase: PHOTON_BASE,
    photonRateLimitMs: PHOTON_RATE_LIMIT_MS,
    mapmyindiaConfigured: Boolean(process.env.MAPMYINDIA_API_KEY),
    maxConcurrent: MAX_CONCURRENT_REQUESTS,
  };
}
