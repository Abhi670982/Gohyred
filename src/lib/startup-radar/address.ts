/**
 * Startup Radar — Address helpers (pure, no I/O)
 *
 * Everything here is deterministic and unit-testable. It turns raw address
 * evidence into:
 *   - a canonical full-address string for geocoding
 *   - a normalized cache key (street-level, NOT city-level)
 *   - a LocationPrecision classification
 *   - Delhi NCR geo/city membership checks
 *
 * CORE RULE: only street-level verified addresses may ever become a Radar
 * marker. City/region-only text is never geocoded into a fake coordinate.
 */

import type { LocationPrecision } from "@prisma/client";

export type { LocationPrecision };

// ── Delhi NCR vocabulary ──────────────────────────────────────────────────
// Every city alias a crawled job location or discovered office can carry.
export const NCR_CITY_ALIASES: Record<string, string> = {
  delhi: "Delhi",
  "new delhi": "Delhi",
  "delhi ncr": "Delhi",
  "ncr": "Delhi NCR",
  gurugram: "Gurugram",
  gurgaon: "Gurugram",
  noida: "Noida",
  "greater noida": "Greater Noida",
  faridabad: "Faridabad",
  ghaziabad: "Ghaziabad",
};

/** Canonical NCR city names used in the Startup.city column. */
export const NCR_CITY_NAMES = [
  "Delhi",
  "Gurugram",
  "Noida",
  "Greater Noida",
  "Faridabad",
  "Ghaziabad",
];

/**
 * Return the canonical NCR city name for a free-text city/locality, or null
 * when the text does not clearly reference a Delhi NCR city.
 */
export function canonicalNcrCity(text: string | null | undefined): string | null {
  if (!text) return null;
  const lower = text.toLowerCase().replace(/[\s,._-]+/g, " ").trim();
  if (lower.includes("gurugram") || lower.includes("gurgaon")) return "Gurugram";
  if (lower.includes("greater noida")) return "Greater Noida";
  if (lower.includes("noida")) return "Noida";
  if (lower.includes("faridabad")) return "Faridabad";
  if (lower.includes("ghaziabad")) return "Ghaziabad";
  if (lower.includes("new delhi") || lower.includes("delhi")) return "Delhi";
  return null;
}

/** True when the text references a Delhi NCR city. */
export function mentionsNcrCity(text: string | null | undefined): boolean {
  return canonicalNcrCity(text) !== null;
}

// ── Text normalization ────────────────────────────────────────────────────

/**
 * Collapse + lowercase arbitrary text into a comparable token form.
 * Used for geocode cache keys — so semantically equal addresses reuse the
 * same geocode result, while DIFFERENT addresses never collide.
 *
 * Deliberately normalizes only lexical variation ("Gurgaon" ≡ "Gurugram"),
 * never structural differences: two distinct street addresses produce
 * different keys. A bare city ("gurugram") and a street address
 * ("sector 44 gurugram") also produce different keys.
 */
export function normalizeAddressForKey(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\bgurgaon\b/g, "gurugram")
    .replace(/\bnew delhi\b/g, "new delhi")
    .replace(/\bindia\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Remove empty + duplicate segments when assembling a display address. */
function dedupeSegments(parts: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const raw of parts) {
    const seg = (raw || "").trim().replace(/\s+/g, " ");
    if (!seg) continue;
    const lower = seg.toLowerCase();
    if (out.some((o) => o.toLowerCase().includes(lower) || lower.includes(o.toLowerCase()))) continue;
    out.push(seg);
  }
  return out;
}

/** True when the segment already ends with the same country/city token. */
function appendToken(segments: string[], token: string | null | undefined): string[] {
  if (!token) return segments;
  const t = token.trim();
  if (!t) return segments;
  const last = segments.length ? segments[segments.length - 1].toLowerCase() : "";
  if (last.includes(t.toLowerCase())) return segments;
  return [...segments, t];
}

/**
 * Assemble a full, geocoder-ready address from structured parts.
 * Example: "Tower A, DLF Phase 2, Sector 25, Gurugram, Haryana 122002, India"
 */
export function buildFullAddress(parts: {
  streetAddress?: string | null;
  address?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
}): string {
  let segments = dedupeSegments([parts.streetAddress, parts.address]);
  // Only keep the city when street-level detail exists; a bare city is a
  // signal, never a geocode target.
  if (segments.length > 0) {
    segments = appendToken(segments, parts.city);
    segments = appendToken(segments, parts.region);
  }
  if (parts.postalCode) {
    const pin = parts.postalCode.trim();
    if (!segments.some((s) => s.includes(pin))) segments.push(pin);
  }
  segments = appendToken(segments, parts.country || "India");
  return segments.join(", ");
}

/** True when a string carries postal-code-strength street evidence (6-digit PIN). */
export function hasIndianPostalCode(text: string | null | undefined): boolean {
  if (!text) return false;
  return /\b\d{6}\b/.test(text);
}

// Street/building-level evidence keywords — what separates a geocodable
// address from a city-only sentence.
const STREET_LEVEL_PATTERN =
  /\b(sector\s*[-–]?\s*\d+|phase\s*[-–]?\s*\d+|street|st\.|road|rd\.|marg|lane|avenue|ave\.|plot\s*(no\.?|number)?\s*\d*|block\s*[a-z0-9]|tower|towers|floor|building|centre|center|plaza|business\s*park|industrial\s*area|house\s*(no\.?|number)?\s*\d+|unit\s*\d+|b\d{1,3}|c\d{1,3}|d\d{1,3}|sq\.?\s*ft|floor\s*\d+)\b/i;

/** True when the combined evidence text is street/building-level. */
export function isStreetLevelAddress(text: string | null | undefined): boolean {
  if (!text) return false;
  return STREET_LEVEL_PATTERN.test(text);
}

/** True when the street evidence names a building/office complex (not a road). */
const BUILDING_LEVEL_PATTERN =
  /\b(tower|towers|floor|building|centre|center|plaza|business\s*par[kc]|industrial\s*area|phase\s*[-–]?\s*\d+|block\s*[a-z0-9]|house\s*no|unit\s*\d+)\b/i;

export function isBuildingLevelAddress(text: string | null | undefined): boolean {
  if (!text) return false;
  return BUILDING_LEVEL_PATTERN.test(text);
}

/**
 * Classify evidence into a LocationPrecision.
 *
 * Order matters and is conservative:
 *   EXACT_ADDRESS   street text + 6-digit PIN (or building number) + locality
 *   BUILDING_OFFICE street text with building/complex evidence, no PIN
 *   POSTAL_CODE     PIN present but no street evidence (area-level → stored,
 *                   never a Radar marker)
 *   CITY / REGION   locality only — never geocoded
 *   UNKNOWN         nothing usable
 *
 * Only EXACT_ADDRESS and BUILDING_OFFICE are Radar-eligible.
 */

export function classifyLocationPrecision(parts: {
  streetAddress?: string | null;
  address?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
}): LocationPrecision {
  const street = (parts.streetAddress || parts.address || "").trim();
  const hasCity = Boolean(canonicalNcrCity(parts.city) || (parts.city && parts.city.trim()));
  const hasRegion = Boolean(parts.region && parts.region.trim());
  const hasPin = hasIndianPostalCode([parts.streetAddress, parts.address, parts.postalCode].join(" "));

  if (street) {
    if (isBuildingLevelAddress(street)) return "BUILDING_OFFICE";
    if (isStreetLevelAddress(street)) return "EXACT_ADDRESS";
    if (hasPin && hasCity) return "POSTAL_CODE";
    if (hasCity) return "CITY";
    if (hasRegion) return "REGION";
    return "UNKNOWN";
  }
  if (hasPin && hasCity) return "POSTAL_CODE";
  if (hasCity) return "CITY";
  if (hasRegion) return "REGION";
  return "UNKNOWN";
}

/**
 * True when a country field means India. Evidence arrives in many shapes:
 * JSON-LD uses ISO codes ("IN"), HTML text uses "India"/"IND". The geocode
 * gate must accept ALL of them — rejecting "IN" silently skipped every
 * JSON-LD-discovered Indian office from geocoding (root cause of a
 * verified-but-never-markered bug).
 */
export function isIndiaCountry(country: string | null | undefined): boolean {
  if (!country) return false;
  const c = country.trim().toLowerCase().replace(/\.$/, "");
  return c === "in" || c === "ind" || c === "india" || c === "republic of india" || c === "bharat";
}

/** Only these precisions may ever become a Radar marker. */
export const RADAR_ELIGIBLE_PRECISIONS = new Set(["EXACT_ADDRESS", "BUILDING_OFFICE"] as const);

export function isRadarEligiblePrecision(
  p: string | null | undefined
): p is "EXACT_ADDRESS" | "BUILDING_OFFICE" {
  return p === "EXACT_ADDRESS" || p === "BUILDING_OFFICE";
}

/**
 * Extract the 6-digit Indian postal code from free text.
 */
export function extractPostalCode(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = text.match(/\b\d{6}\b/);
  return m ? m[0] : null;
}

/** Strip a 6-digit PIN from text (e.g. before using the city portion). */
export function stripPostalCode(text: string): string {
  return text.replace(/\b\d{6}\b/g, " ").replace(/\s+/g, " ").trim();
}

/** Generic street words that cannot corroborate a place on their own. */
const NON_CORROBORATING_WORDS = new Set([
  "plot", "floor", "sector", "phase", "block", "road", "street", "tower",
  "towers", "building", "office", "park", "area", "nagar", "india", "uttar",
  "pradesh", "haryana", "delhi", "gurugram", "noida", "faridabad", "ghaziabad",
  "number", "suite", "unit",
]);

/**
 * Extract the discriminating tokens of a full address: the pieces a correct
 * geocoder hit MUST corroborate. Conservative on purpose — Indian sector-grid
 * addresses ("Sector 144, Noida") are routinely mis-matched by free geocoders
 * to wrong places ("B-144, Sector 10"), so every hit is verified against the
 * address actually asked about before its coordinates are trusted.
 */
export function extractAddressDiscriminators(fullAddress: string | null | undefined): {
  pin: string | null;
  sectorToken: string | null;
  city: string | null;
  streetTokens: string[];
} {
  if (!fullAddress) return { pin: null, sectorToken: null, city: null, streetTokens: [] };
  const pin = extractPostalCode(fullAddress);
  const sectorMatch = fullAddress.match(/\bsector\s*[-–]?\s*(\d{1,3}[a-z]?)\b/i);
  const sectorToken = sectorMatch ? `sector ${sectorMatch[1].toLowerCase()}` : null;
  const city = canonicalNcrCity(fullAddress);
  // Meaningful proper-noun street words (building / company names) that a
  // correct hit would repeat. Generic grid words never corroborate.
  const streetTokens = Array.from(
    new Set(
      fullAddress
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .split(" ")
        .filter((t) => t.length >= 4 && !/\d/.test(t) && !NON_CORROBORATING_WORDS.has(t))
    )
  ).slice(0, 8);
  return { pin, sectorToken, city, streetTokens };
}

/**
 * Verify a geocoder hit against the address it was asked for. All checks run
 * on normalized text (lowercased, punctuation-stripped, gurgaon→gurugram),
 * so "Sector - 44" matches "Sector 44" and city spellings are equivalent.
 *
 * Rules (ordered, strict-first):
 *   - a CONTRADICTORY sector token in the hit (different number, e.g. asked
 *     "Sector 144", hit says "Sector 10") always rejects
 *   - the asked sector missing from the hit rejects, UNLESS the hit
 *     corroborates the place another way: matching PIN AND ≥2 proper-noun
 *     street tokens (a hit naming the exact building is trustworthy even
 *     when OSM omits the sector number)
 *   - a 6-digit PIN: OSM India suburb/locality records frequently OMIT the
 *     PIN and occasionally carry a DIFFERENT delivery PIN for the same
 *     block. A missing or mismatched PIN is therefore NOT evidence of a
 *     wrong place — the hit is accepted when the discriminating geography
 *     corroborates: the asked sector AND NCR city both appear, or the city
 *     plus ≥2 proper-noun street tokens. A contradictory sector (rule 1)
 *     still rejects regardless of PIN agreement.
 *   - an NCR city in the address MUST appear in the hit (strict)
 *   - with NO discriminators at all (rare — raw street text), accept: the
 *     caller already gated this to a street-level verified address.
 */
export function geocodeHitMatchesAddress(displayName: string | null | undefined, fullAddress: string | null | undefined): boolean {
  if (!displayName) return false;
  const { pin, sectorToken, city, streetTokens } = extractAddressDiscriminators(fullAddress);
  if (!pin && !sectorToken && !city) return true; // nothing to disprove

  const hit = normalizeAddressForKey(displayName);
  if (!hit) return false;

  const cityNorm = city ? normalizeAddressForKey(city) : null;
  const cityOk = !cityNorm || hit.includes(cityNorm);
  const streetCorroborated = streetTokens.filter((t) => hit.includes(t)).length >= 2;

  if (sectorToken && !new RegExp(`\\b${sectorToken}\\b`).test(hit)) {
    // Hit names some OTHER sector → contradiction unless strongly corroborated.
    if (!(pin && new RegExp(`\\b${pin}\\b`).test(hit) && streetCorroborated)) return false;
  }
  // PIN relaxed (see docblock): missing or mismatched PIN in the hit is
  // tolerated when sector+city (or city+street tokens) corroborate the place.
  if (pin && !new RegExp(`\\b${pin}\\b`).test(hit)) {
    const sectorOk = !sectorToken || new RegExp(`\\b${sectorToken}\\b`).test(hit);
    if (!((sectorOk && cityOk) || (cityOk && streetCorroborated))) return false;
  }
  if (cityNorm && !hit.includes(cityNorm)) return false;
  return true;
}

/**
 * Normalize a discovered city token to a display city (works for any Indian
 * city, not just NCR — used for the Startup.city fallback / registry city).
 */
export function prettyCity(city: string | null | undefined): string | null {
  if (!city) return null;
  const c = city.trim().replace(/[,;]+$/g, "");
  if (!c) return null;
  const ncr = canonicalNcrCity(c);
  if (ncr) return ncr === "Delhi NCR" ? "Delhi" : ncr;
  // Title-case remaining tokens (skip filler words).
  return c
    .split(/\s+/)
    .map((w) => (["and", "of", "the", "&"].includes(w.toLowerCase()) ? w.toLowerCase() : w[0]?.toUpperCase() + w.slice(1).toLowerCase()))
    .join(" ");
}

// ── Company-name helpers (for official-site association) ──────────────────

/** Keep only meaningful tokens (>=4 chars, alpha-numeric) of a company name. */
export function significantCompanyTokens(name: string | null | undefined): string[] {
  if (!name) return [];
  const tokens = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length >= 4);
  const stop = new Set([
    "private", "limited", "technologies", "technology", "software", "systems",
    "solutions", "services", "digital", "labs", "group", "global", "india",
    "international", "company", "enterprises", "corporation", "incorporated",
    "consulting", "pvtltd",
  ]);
  return tokens.filter((t) => !stop.has(t));
}

/**
 * Loose hostname↔company association: every significant company token must
 * appear in the host, OR the host is the company name run together
 * ("openai" ~ "openai.com"). Used ONLY to pick a candidate official domain —
 * address evidence is still verified on the official site itself.
 */
export function hostMatchesCompany(host: string, companyName: string): boolean {
  const hostClean = host.toLowerCase().replace(/^www\./, "").replace(/\.(com|in|co|io|ai|org|net|dev|app|tech|careers?|jobs?)$/i, "");
  const tokens = significantCompanyTokens(companyName);
  if (tokens.length === 0) return false;
  // Direct match: openai.com ↔ OpenAI; uniqlo... stopword-stripped edge cases.
  if (hostClean === tokens.join("")) return true;
  return tokens.every((t) => hostClean.includes(t));
}
