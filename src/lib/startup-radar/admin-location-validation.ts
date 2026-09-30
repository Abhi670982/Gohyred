/**
 * Startup Radar — Admin Verified Locations (pure validation layer)
 *
 * Pure, deterministic, unit-testable helpers backing the admin location
 * review workflow. NO DB, NO network, NO geocoding — the DB/geocode side
 * lives in admin-location-review.ts.
 *
 * CORE RULES (mirrors the auto-enrichment quality gate):
 *   - Admin input is NOT trusted blindly: only street/building-level evidence
 *     naming a Delhi NCR city (with PIN strongly preferred) is accepted.
 *   - A bare city ("Delhi"), bare PIN, or company name is REJECTED with a
 *     specific reason the admin can act on.
 *   - Verification is strict: admin approval never bypasses the geographic
 *     gate (India → NCR bounds → hit-vs-address corroboration → precision).
 *   - No fake markers: city centroids, jitter, or job-city text never become
 *     coordinates. A rejected address produces NO marker and NO cache write.
 */

import type { AdminLocationState, EnrichmentStatus, LocationPrecision } from "@prisma/client";
import {
  canonicalNcrCity,
  classifyLocationPrecision,
  extractPostalCode,
  hasIndianPostalCode,
  isBuildingLevelAddress,
  isIndiaCountry,
  isRadarEligiblePrecision,
  isStreetLevelAddress,
  normalizeAddressForKey,
} from "./address";
import { REGIONS } from "./constants";

// ── Limits (server-enforced; mirrors the API layer) ───────────────────────

export const MAX_ADDRESS_LENGTH = 500;
export const MIN_ADDRESS_LENGTH = 10;
export const MIN_SEARCH_LENGTH = 2;
export const MAX_PAGE_SIZE = 50;
export const DEFAULT_PAGE_SIZE = 20;
/** Evidence-URL cap (metadata only — never fetched server-side). */
export const MAX_SOURCE_URL_LENGTH = 500;

/** Attempts after which a FAILED company is considered automation-exhausted. */
export const AUTO_ENRICHMENT_MAX_ATTEMPTS = 3;

// ── Address input validation ──────────────────────────────────────────────

export interface ValidatedAddress {
  /** Discriminant for the rejection union. */
  ok: true;
  /** Trimmed, whitespace-collapsed single-line address. */
  fullAddress: string;
  /** 6-digit Indian PIN when present in the input. */
  postalCode: string | null;
  /** Canonical NCR city detected in the input (null when absent). */
  city: string | null;
  precision: LocationPrecision;
}

export interface AddressRejection {
  ok: false;
  /** Stable machine-readable reason code. */
  code:
    | "empty"
    | "too_short"
    | "too_long"
    | "city_only"
    | "pin_only"
    | "company_name_only"
    | "no_ncr_city"
    | "no_street_evidence"
    | "outside_india";
  /** Human-readable explanation for the admin UI. */
  reason: string;
}

/**
 * Validate + normalize raw admin address input.
 *
 * Accepts a free-text Indian address. Requirements:
 *   - references a Delhi NCR city (the Radar scope), AND
 *   - carries street/building-level evidence (sector/road/tower/plot/…), AND
 *   - is not ONLY a city name, ONLY a PIN, or a bare company name.
 *
 * A PIN alone or a PIN + city without street evidence is rejected: a
 * POSTAL_CODE precision is area-level and never becomes a Radar marker, so
 * accepting it here would set the admin up for a guaranteed verification
 * failure. The PIN is still extracted when present alongside street evidence.
 */
export function validateAdminAddress(raw: string | null | undefined): ValidatedAddress | AddressRejection {
  const input = (raw || "").replace(/\s+/g, " ").trim();
  if (!input) {
    return { ok: false, code: "empty", reason: "Address is required." };
  }
  if (input.length > MAX_ADDRESS_LENGTH) {
    return { ok: false, code: "too_long", reason: `Address is too long (max ${MAX_ADDRESS_LENGTH} characters).` };
  }

  // City-only + PIN-only detection run BEFORE the length gate: "Delhi" and
  // "201301" must be told WHY they were rejected, not just that they were
  // short. Specific, actionable reasons are the point of validation.
  const earlyCity = canonicalNcrCity(input);
  const earlyPin = extractPostalCode(input);
  const earlyStripped = stripKnownTokens(input.toLowerCase(), earlyCity, earlyPin);
  if (/^\d{6}$/.test(input.replace(/\s/g, ""))) {
    return {
      ok: false,
      code: "pin_only",
      reason: "A postal code alone is not enough — include the street/building and city.",
    };
  }
  if (earlyCity && !isStreetLevelAddress(input) && earlyStripped.length < 4) {
    return {
      ok: false,
      code: "city_only",
      reason: `"${input}" is only a city name — include the street/building (e.g. plot no, sector, tower) and PIN.`,
    };
  }
  if (input.length < MIN_ADDRESS_LENGTH) {
    return { ok: false, code: "too_short", reason: `Address is too short — include the street/building, city and PIN.` };
  }

  const lower = input.toLowerCase();
  const city = canonicalNcrCity(input);
  const pin = extractPostalCode(input);
  const pinOnly = /^\d{6}$/.test(lower.replace(/\s/g, ""));

  // Bare company name: no address vocabulary at all.
  const hasAddressVocabulary =
    isStreetLevelAddress(input) || hasIndianPostalCode(input) || Boolean(city);
  if (!hasAddressVocabulary) {
    return {
      ok: false,
      code: "company_name_only",
      reason: "This does not look like a physical address — include the street/building, locality, city and PIN.",
    };
  }

  // Only a PIN (with or without separators).
  if (pinOnly) {
    return {
      ok: false,
      code: "pin_only",
      reason: "A postal code alone is not enough — include the street/building and city.",
    };
  }

  // No NCR city anywhere → outside Radar scope.
  if (!city) {
    return {
      ok: false,
      code: "no_ncr_city",
      reason: "Startup Radar covers Delhi NCR only — the address must name Delhi, Gurugram/Gurgaon, Noida, Greater Noida, Faridabad or Ghaziabad.",
    };
  }

  // City-only input ("Delhi", "Noida, Uttar Pradesh", …): street evidence is
  // the thing that separates a geocodable address from a city label.
  const stripped = stripKnownTokens(lower, city, pin);
  const hasStreetEvidence = isStreetLevelAddress(input) || stripped.length >= 4;
  if (!hasStreetEvidence) {
    return {
      ok: false,
      code: "city_only",
      reason: `"${input}" is only a city name — include the street/building (e.g. plot no, sector, tower) and PIN.`,
    };
  }

  const precision = classifyLocationPrecision({ address: input, city, postalCode: pin });
  if (!isRadarEligiblePrecision(precision)) {
    return {
      ok: false,
      code: "no_street_evidence",
      reason: "Not enough street-level detail — add the building/tower/plot/sector or a street with a 6-digit PIN.",
    };
  }

  return {
    ok: true,
    fullAddress: input,
    postalCode: pin,
    city,
    precision,
  };
}

/**
 * Relaxed address validation used when a manual pin is already provided.
 *
 * The address is a human-readable label only — the pin coordinates are the
 * authoritative location. We therefore accept any non-empty string up to the
 * length cap: city-only, locality-only, partial addresses, and non-NCR place
 * names are all fine. Only the hard limits (empty / too long) are enforced.
 */
export function validateAdminAddressRelaxed(
  raw: string | null | undefined,
): ValidatedAddress | AddressRejection {
  const input = (raw || "").replace(/\s+/g, " ").trim();
  if (!input) {
    return { ok: false, code: "empty", reason: "Address is required — enter at least a city or locality name." };
  }
  if (input.length > MAX_ADDRESS_LENGTH) {
    return { ok: false, code: "too_long", reason: `Address is too long (max ${MAX_ADDRESS_LENGTH} characters).` };
  }
  // Extract whatever city / PIN hints are present — best-effort, not required.
  const city = canonicalNcrCity(input);
  const pin  = extractPostalCode(input);
  const precision = classifyLocationPrecision({ address: input, city, postalCode: pin });
  // For manual-pin submissions we always store EXACT_ADDRESS precision
  // (the admin confirmed the exact point on the map); the address string is
  // a display label, not a geocoding target. Override it here so the caller
  // doesn't have to remember to do so.
  return {
    ok: true,
    fullAddress: input,
    postalCode: pin,
    city,
    precision: "EXACT_ADDRESS",
  };
}

/** Remove known city/PIN tokens to see whether anything meaningful remains. */
function stripKnownTokens(lower: string, city: string | null, pin: string | null): string {
  let s = ` ${lower} `;
  if (pin) s = s.replace(new RegExp(`\\b${pin}\\b`, "g"), " ");
  for (const token of ["delhi", "new delhi", "gurugram", "gurgaon", "noida", "greater noida", "faridabad", "ghaziabad", "ncr", "india", "uttar pradesh", "haryana"]) {
    s = s.replace(new RegExp(`\\b${token}\\b`, "g"), " ");
  }
  return s.replace(/[^a-z0-9]+/g, " ").trim();
}

// ── Queue status derivation ───────────────────────────────────────────────

export interface QueueStatusContext {
  enrichmentStatus: EnrichmentStatus | null;
  adminState: AdminLocationState;
  attempts: number;
  lastErrorCategory: string | null;
}

/**
 * Derive the human-facing status for one queue row.
 *
 * Automation-exhausted companies (FAILED and attempts >= threshold) surface
 * as "Needs manual location" — the human fallback the queue exists for.
 * Companies still inside their retry cooldown show as retrying, so the admin
 * knows automation has not given up on them yet.
 */
export function deriveQueueStatus(ctx: QueueStatusContext): {
  label: string;
  tone: "pending" | "retrying" | "exhausted" | "submitted";
} {
  if (ctx.enrichmentStatus === "FAILED" && ctx.attempts >= AUTO_ENRICHMENT_MAX_ATTEMPTS) {
    return { label: "Needs manual location", tone: "exhausted" };
  }
  if (ctx.adminState === "NEEDS_ADMIN_REVIEW") {
    return { label: "Needs manual location", tone: "exhausted" };
  }
  if (ctx.enrichmentStatus === "FAILED" || ctx.enrichmentStatus === "RUNNING") {
    return { label: "Auto-enrichment retrying", tone: "retrying" };
  }
  return { label: "Needs location", tone: "pending" };
}

// ── Queue eligibility (pure rule, shared by SQL + tests) ──────────────────

/**
 * The canonical eligibility rule, in words:
 *   isStartup = true
 *   AND no radar-eligible location exists
 *   AND no verified MANUAL (admin) location exists
 *   AND enrichment row is missing OR adminState != ADMIN_RESOLVED
 *
 * Expressed here for documentation + tests; the SQL implementation lives in
 * admin-location-review.ts (listStartupsNeedingLocation).
 */
export const QUEUE_ELIGIBILITY_RULE =
  "startup without radar-eligible location, without verified manual location, and not admin-resolved";

// ── Geocode-result sanity (fake-marker guards) ────────────────────────────

/**
 * Reject geocoder hits that are obviously NOT a real office location:
 *   - city/village/state-level features (centroid failure mode)
 *   - administrative "places" without street/building character
 * The full address was already corroborated by geocodeHitMatchesAddress();
 * this adds a category-level guard so a bare-city hit can never become a
 * marker even when its display name happens to echo the input.
 */
const NON_STREET_CATEGORIES = new Set([
  "city",
  "town",
  "village",
  "hamlet",
  "municipality",
  "borough",
  "suburb",
  "quarter",
  "state",
  "province",
  "country",
  "county",
  "district",
  "administrative",
]);

export function isStreetLevelGeocodeCategory(category: string | null | undefined): boolean {
  if (!category) return true; // unknown category → rely on the address-corroboration gate
  return !NON_STREET_CATEGORIES.has(category.toLowerCase());
}

// ── Idempotency helpers ───────────────────────────────────────────────────

/** Normalized-address hash input for the (startupId, addressHash) unique key. */
export function adminAddressHash(fullAddress: string): string {
  return normalizeAddressForKey(fullAddress);
}

// ── Manual pin validation (admin map picker) ─────────────────────────

export type ManualPinRejection = {
  ok: false;
  code: "missing_coordinates" | "invalid_coordinates" | "not_ncr";
  message: string;
};

/**
 * Validate admin-submitted manual pin coordinates (server-side; the client
 * picker is never trusted). Rejects NaN/Infinity/objects/strings implicitly
 * via the typeof + Number.isFinite gate.
 *
 * NOTE: The Delhi-NCR bounds check has been intentionally removed. Admins
 * may place markers for startups anywhere in the world — only numeric
 * validity and the universal lat/lng range are enforced server-side.
 */
export function validateManualPin(
  latitude: unknown,
  longitude: unknown
): { ok: true; latitude: number; longitude: number } | ManualPinRejection {
  if (latitude === undefined || latitude === null || longitude === undefined || longitude === null) {
    return { ok: false, code: "missing_coordinates", message: "Pin coordinates are required — place the pin on the map first." };
  }
  if (typeof latitude !== "number" || typeof longitude !== "number") {
    return { ok: false, code: "invalid_coordinates", message: "Coordinates must be numeric." };
  }
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { ok: false, code: "invalid_coordinates", message: "Coordinates must be finite numbers (no NaN/Infinity)." };
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return { ok: false, code: "invalid_coordinates", message: "Coordinates are outside valid geographic ranges (-90 to 90 lat, -180 to 180 lng)." };
  }
  if (latitude === 0 && longitude === 0) {
    return { ok: false, code: "invalid_coordinates", message: "0,0 is not a valid physical business location." };
  }
  return { ok: true, latitude, longitude };
}

/**
 * Cheap address↔pin consistency check using the EXISTING per-city REGIONS
 * bounds (constants.ts) — no reverse geocoding, no external calls.
 *
 * Returns:
 *   true   → pin inside the named city's bounds
 *   false  → pin inside NCR but OUTSIDE the named city's bounds (mismatch)
 *   null   → no city-specific bounds available ("Delhi NCR" generic) → skip
 */
export function manualPinMatchesAddressCity(latitude: number, longitude: number, city: string | null): boolean | null {
  if (!city) return null;
  // REGIONS has no Greater-Noida entry; its geography sits inside Noida's
  // district envelope, so Noida's bounds are the closest existing region.
  const regionKey = city === "Greater Noida" ? "Noida" : city;
  const region = REGIONS[regionKey];
  if (!region || regionKey === "Delhi NCR") return null;
  const [south, west, north, east] = region.bounds;
  return latitude >= south && latitude <= north && longitude >= west && longitude <= east;
}

// ── Misc ──────────────────────────────────────────────────────────────────

/** India check re-exported so the API layer + tests share one implementation. */
export { isIndiaCountry };
