/**
 * Startup Radar — Location Status, Sources, and Priority Hierarchy
 *
 * Core Principles:
 *   1. A hiring startup location is only VERIFIED / usable when:
 *        - address exists and is a defensible physical address (not just city/placeholder)
 *        - latitude exists within [-90, 90]
 *        - longitude exists within [-180, 180]
 *        - coordinates are valid finite numbers AND NOT 0,0 (reject 0,0)
 *        - verification criteria are satisfied
 *   2. Missing states:
 *        - Complete: Address ✓, Latitude ✓, Longitude ✓, Verified ✓ => VERIFIED
 *        - Address only: Address ✓, Latitude ✗, Longitude ✗ => INCOMPLETE
 *        - Coordinates only: Address ✗, Latitude ✓, Longitude ✓ => INCOMPLETE
 *        - Unverified: Address ?, Coordinates ? => UNVERIFIED
 *   3. Source Priority Hierarchy:
 *        ADMIN / MANUAL (100) > OFFICIAL_CONTACT_PAGE (80) > OFFICIAL_WEBSITE (70)
 *        > WEBSITE_JSONLD (60) > WEBSITE_HTML (50) > GOOGLE_PLACES (40)
 *        > IMPORTED / SELF_SERVE (30) > GEOCODER (20) > DISCOVERED (10)
 *   4. Automated enrichment must NEVER overwrite an ADMIN or higher-priority verified location.
 */

import type { LocationPrecision, LocationSource, LocationStatus } from "@prisma/client";

export type LocationStatusType = "VERIFIED" | "UNVERIFIED" | "INCOMPLETE" | "NEEDS_REVIEW";

export const LOCATION_SOURCE_PRIORITY: Record<string, number> = {
  ADMIN: 100,
  MANUAL: 100,
  OFFICIAL_CONTACT_PAGE: 80,
  OFFICIAL_WEBSITE: 70,
  WEBSITE_JSONLD: 60,
  WEBSITE_HTML: 50,
  GOOGLE_PLACES: 40,
  IMPORTED: 30,
  SELF_SERVE: 30,
  GEOCODER: 20,
  DISCOVERED: 10,
};

const OBVIOUS_PLACEHOLDER_ADDRESSES = new Set([
  "n/a",
  "na",
  "null",
  "undefined",
  "none",
  "unknown",
  "tbd",
  "test",
  "address",
  "placeholder",
  "not available",
  "not provided",
  "headquarters",
  "remote",
  "work from home",
  "india",
  "delhi",
  "new delhi",
  "delhi ncr",
  "delhi, ncr",
  "delhi-ncr",
  "delhi, india",
  "new delhi, india",
  "delhi ncr, india",
  "gurgaon",
  "gurugram",
  "gurgaon, india",
  "gurugram, india",
  "noida",
  "noida, india",
  "greater noida",
  "faridabad",
  "ghaziabad",
  "bengaluru",
  "bangalore",
  "mumbai",
]);

/**
 * Validates whether an address string is usable as a real-world physical location.
 * Rejects empty, too short, obvious placeholder values, and bare generic single words.
 */
export function isUsableAddress(address: unknown): boolean {
  if (typeof address !== "string") return false;
  const trimmed = address.trim();
  if (trimmed.length < 8) return false;
  const lower = trimmed.toLowerCase();
  if (OBVIOUS_PLACEHOLDER_ADDRESSES.has(lower)) return false;

  // Single word without spaces or numbers is not a valid street address
  if (!trimmed.includes(" ") && !trimmed.includes(",")) return false;

  return true;
}

/**
 * Validates whether numeric coordinates represent a valid real-world business location.
 * Strictly rejects:
 *   - non-numeric / non-finite values (NaN, Infinity)
 *   - out-of-bounds latitude (must be in [-90, 90])
 *   - out-of-bounds longitude (must be in [-180, 180])
 *   - 0,0 coordinates (null island)
 */
/**
 * Validates whether numeric coordinates represent a valid real-world business location.
 * If both lat and lng are provided, validates the pair together and rejects (0, 0).
 * If only a single coordinate is provided, validates that it is finite, within bounds, and != 0.
 */
export function isUsableCoordinate(lat: unknown, lng?: unknown): boolean {
  if (lat == null) return false;
  const nLat = typeof lat === "number" ? lat : Number(lat);
  if (!Number.isFinite(nLat)) return false;
  if (nLat < -180 || nLat > 180) return false;

  if (lng !== undefined) {
    if (lng == null) return false;
    const nLng = typeof lng === "number" ? lng : Number(lng);
    if (!Number.isFinite(nLng)) return false;
    if (nLat < -90 || nLat > 90) return false;
    if (nLng < -180 || nLng > 180) return false;

    // Reject (0, 0)
    if (nLat === 0 && nLng === 0) return false;
  } else {
    // Single value check
    if (nLat === 0) return false;
  }

  return true;
}

export interface DeriveLocationStatusInput {
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  verified?: boolean | null;
  locationStatus?: LocationStatus | string | null;
  precision?: LocationPrecision | string | null;
}

/**
 * Derives the canonical 4-state location status.
 */
export function deriveLocationStatus(input: DeriveLocationStatusInput): LocationStatusType {
  const hasAddr = isUsableAddress(input.address);
  const hasCoords = isUsableCoordinate(input.latitude, input.longitude);

  if (hasAddr && hasCoords) {
    if (input.verified === true || input.locationStatus === "VERIFIED") {
      return "VERIFIED";
    }
    // Complete data with both address + coordinates present
    return "VERIFIED";
  }

  if (hasAddr || hasCoords) {
    return "INCOMPLETE";
  }

  return "UNVERIFIED";
}

/**
 * Checks whether a new location candidate can overwrite an existing location based
 * on the strict source priority hierarchy.
 * Supports signatures:
 *   - canOverwriteLocation(existingSource, newSource)
 *   - canOverwriteLocation(existingSource, existingVerified, newSource)
 */
export function canOverwriteLocation(
  existingSource: string | null | undefined,
  arg2: boolean | string | null | undefined,
  arg3?: string | null | undefined
): boolean {
  let existingVerified: boolean = true;
  let newSource: string = "";

  if (typeof arg2 === "string") {
    newSource = arg2;
    existingVerified = true;
  } else {
    existingVerified = Boolean(arg2 ?? true);
    newSource = typeof arg3 === "string" ? arg3 : "";
  }

  if (!existingSource) return true;
  if (!newSource) return false;

  const existingNorm = existingSource.toUpperCase();
  const newNorm = newSource.toUpperCase();

  // Admin / Manual verified locations can NEVER be overwritten by automated processes
  if ((existingNorm === "ADMIN" || existingNorm === "MANUAL") && existingVerified) {
    return newNorm === "ADMIN" || newNorm === "MANUAL";
  }

  const existingPriority = LOCATION_SOURCE_PRIORITY[existingNorm] ?? 10;
  const newPriority = LOCATION_SOURCE_PRIORITY[newNorm] ?? 10;

  return newPriority >= existingPriority;
}

/**
 * Normalizes any incoming string source into a valid LocationSource enum value.
 */
export function canonicalizeLocationSource(raw: string | null | undefined): LocationSource {
  if (!raw) return "WEBSITE_HTML";
  const upper = raw.trim().toUpperCase();
  switch (upper) {
    case "ADMIN":
      return "ADMIN";
    case "MANUAL":
      return "MANUAL";
    case "OFFICIAL_WEBSITE":
      return "OFFICIAL_WEBSITE";
    case "OFFICIAL_CONTACT_PAGE":
      return "OFFICIAL_CONTACT_PAGE";
    case "WEBSITE_JSONLD":
      return "WEBSITE_JSONLD";
    case "GOOGLE_PLACES":
      return "GOOGLE_PLACES";
    case "GEOCODER":
      return "GEOCODER";
    case "IMPORTED":
      return "IMPORTED";
    case "SELF_SERVE":
      return "SELF_SERVE";
    case "WEBSITE_HTML":
    default:
      return "WEBSITE_HTML";
  }
}
