/**
 * Startup Radar Geography — SINGLE SOURCE OF TRUTH
 *
 * Every layer (ingestion, geocoder, API, frontend map, cleanup scripts) must
 * derive its geographic rules from this module. Do NOT define competing
 * bounds/location rules anywhere else.
 *
 * Allowed region: the product's Delhi NCR scope (Delhi, New Delhi, Gurugram,
 * Gurgaon, Noida, Greater Noida, Faridabad, Ghaziabad). The bounding box below
 * is the union of the per-city bounds already used by the product's map
 * (src/lib/startup-radar/constants.ts REGIONS['Delhi NCR']) plus a small
 * buffer, and is the authoritative eligibility box for Startup Radar.
 *
 *   South-west corner: (28.20°N, 76.80°E)
 *   North-east corner: (28.90°N, 77.60°E)
 *
 * Location-string rule (used by ingestion):
 *   A location is Delhi NCR ONLY when it names an NCR city/area explicitly
 *   AND does not also name a non-NCR metro. Examples:
 *     "Delhi, India"              → ALLOWED
 *     "Gurugram, Haryana"         → ALLOWED
 *     "Delhi / Remote"            → ALLOWED (explicit NCR city wins)
 *     "Delhi / Bangalore"         → NOT ALLOWED (ambiguous multi-metro)
 *     "Bengaluru; Gurugram"       → NOT ALLOWED (ambiguous multi-metro)
 *     "Remote - India"            → NOT ALLOWED (no NCR city named)
 *     "Pan India"                 → NOT ALLOWED (no NCR city named)
 *     "Anywhere in India"         → NOT ALLOWED (no NCR city named)
 *     "Multiple Locations"        → NOT ALLOWED (no NCR city named)
 *     "Manila, NCR, Philippines"  → NOT ALLOWED (bare "NCR" needs Indian context)
 *
 * IMPORTANT: never geocode "Delhi, India" blindly — Nominatim returns a
 * Bangalore shop named "Delhi 6 Mattress World" for that query. Geocode
 * results are ALWAYS validated against STARTUP_RADAR_BOUNDS.
 */

// ── The single allowed region ────────────────────────────────────────────
// Format: [southLat, westLng, northLat, eastLng]
export const STARTUP_RADAR_BOUNDS: readonly [number, number, number, number] =
  [28.20, 76.80, 28.90, 77.60];

export const STARTUP_RADAR_CENTER: readonly [number, number] = [28.6139, 77.2090];

/**
 * Map navigation box (viewport may pan/zoom within this). Slightly larger than
 * the data eligibility box so edge markers stay comfortably visible while the
 * user can never navigate into unsupported regions (South India, etc.).
 */
export const MAP_NAVIGATION_PADDING_DEG = 0.35;
export const MAP_NAVIGATION_BOUNDS: readonly [number, number, number, number] = [
  STARTUP_RADAR_BOUNDS[0] - MAP_NAVIGATION_PADDING_DEG,
  STARTUP_RADAR_BOUNDS[1] - MAP_NAVIGATION_PADDING_DEG,
  STARTUP_RADAR_BOUNDS[2] + MAP_NAVIGATION_PADDING_DEG,
  STARTUP_RADAR_BOUNDS[3] + MAP_NAVIGATION_PADDING_DEG,
];

/**
 * Known Delhi NCR city → coordinates. These are trusted (never network-
 * dependent) and are the FIRST choice for geocoding. Keys are lowercase.
 */
export const CITY_COORDINATES: Record<string, { lat: number; lng: number }> = {
  "delhi": { lat: 28.6139, lng: 77.2090 },
  "new delhi": { lat: 28.6139, lng: 77.2090 },
  "gurugram": { lat: 28.4595, lng: 77.0266 },
  "gurgaon": { lat: 28.4595, lng: 77.0266 },
  "noida": { lat: 28.5355, lng: 77.3910 },
  "greater noida": { lat: 28.4744, lng: 77.5040 },
  "faridabad": { lat: 28.4089, lng: 77.3178 },
  "ghaziabad": { lat: 28.6692, lng: 77.4538 },
  "delhi ncr": { lat: 28.6139, lng: 77.2090 },
};

// ── Location-string detection ────────────────────────────────────────────

/** NCR city names — a word-boundary match makes a location Delhi NCR. */
const NCR_CITY_KEYWORDS = [
  "new delhi",
  "gurugram",
  "gurgaon",
  "greater noida",
  "faridabad",
  "ghaziabad",
  "delhi",
  "noida",
] as const;

/**
 * Non-NCR Indian metros + major cities. Presence of any of these (word-
 * boundary) marks a location as multi-city / ambiguous → NOT Delhi NCR.
 */
const NON_NCR_CITY_KEYWORDS = [
  "bangalore",
  "bengaluru",
  "chennai",
  "hyderabad",
  "pune",
  "mumbai",
  "kolkata",
  "kochi",
  "cochin",
  "ahmedabad",
  "surat",
  "jaipur",
  "lucknow",
  "kanpur",
  "indore",
  "bhopal",
  "nagpur",
  "visakhapatnam",
  "vijayawada",
  "thiruvananthapuram",
  "trivandrum",
  "kozhikode",
  "mysuru",
  "mysore",
  "coimbatore",
  "madurai",
  "goa",
  "chandigarh",
  "dehradun",
  "bhubaneswar",
  "guwahati",
  "raipur",
  "ranchi",
  "patna",
  "varanasi",
  "agra",
  "amritsar",
  "ludhiana",
  "jodhpur",
  "udaipur",
  "nagaland",
  "manipur",
  "assam",
  "kerala",
  "tamil nadu",
  "tamilnadu",
  "andhra pradesh",
  "telangana",
  "karnataka",
  "maharashtra",
  "west bengal",
  "gujarat",
  "odisha",
  "madhya pradesh",
  "rajasthan",
  "chhattisgarh",
] as const;

/** Fuzzy India-context check for bare codes like "DL, IN" / "NCR, IN". */
function hasIndianContext(text: string): boolean {
  return (
    /\bindia\b/.test(text) ||
    /\bin\b/.test(text) ||
    /,\s*in\b/.test(text) ||
    /delhi ncr/.test(text)
  );
}

function matchesAny(text: string, keywords: readonly string[]): boolean {
  return keywords.some((k) => {
    // Word-boundary match, case-insensitive
    const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`, "i").test(text);
  });
}

/**
 * STRICT Delhi NCR location-string check.
 *
 * Rules (documented in the module header):
 *   - Rejects any string that also names a non-NCR metro ("Delhi / Bangalore").
 *   - Requires an explicit NCR city keyword, OR a bare "ncr"/"dl" code with
 *     Indian context ("NCR, IN" / "DL, IN" — but NOT "Manila, NCR, Philippines").
 *   - Remote / Pan-India / Hybrid / "Anywhere in India" without an explicit
 *     NCR city are NOT Delhi NCR.
 */
export function isDelhiNcrLocationString(
  location: string | null | undefined
): boolean {
  if (!location) return false;
  const text = location.toLowerCase().trim();
  if (!text) return false;

  // Multi-metro ambiguity — never treat as Delhi NCR
  if (matchesAny(text, NON_NCR_CITY_KEYWORDS)) return false;

  // Explicit NCR city keyword
  if (matchesAny(text, NCR_CITY_KEYWORDS)) return true;

  // Bare "ncr" / "dl" codes (Indeed format "DL, IN", "New Delhi, DL, IN")
  if (/\bncr\b/.test(text) && hasIndianContext(text)) return true;
  if (/\bdl\b/.test(text) && hasIndianContext(text)) return true;

  return false;
}

// ── Coordinate validation ────────────────────────────────────────────────

/** Range-only validation (finite + lat/lng ranges). */
export function isValidCoordinate(
  lat: number | null | undefined,
  lng: number | null | undefined
): boolean {
  if (typeof lat !== "number" || typeof lng !== "number") return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/** True when the point lies inside the allowed Startup Radar region. */
export function isPointInStartupRadarRegion(
  lat: number | null | undefined,
  lng: number | null | undefined
): boolean {
  if (!isValidCoordinate(lat, lng)) return false;
  const [south, west, north, east] = STARTUP_RADAR_BOUNDS;
  const la = lat as number;
  const ln = lng as number;
  return la >= south && la <= north && ln >= west && ln <= east;
}

// ── City-coordinate resolution ───────────────────────────────────────────

/** Look up trusted coordinates for a city label (lowercase-insensitive). */
export function getCityCoordinates(
  city: string | null | undefined
): { lat: number; lng: number } | null {
  if (!city) return null;
  const key = city.toLowerCase().trim();
  return CITY_COORDINATES[key] || null;
}

/**
 * Deterministic, idempotent jitter for city-center coordinates (±0.02° ≈ 2km)
 * so same-city markers don't stack on a single pixel. Seeded from the record
 * id/name, so re-runs never move markers.
 */
export function jitterCityCoordinates(
  base: { lat: number; lng: number },
  seed: string
): { lat: number; lng: number } {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const toSigned = (v: number) => (h >> v) / 0x7fffffff; // ~[-1, 1]
  const latJitter = toSigned(0) * 0.02;
  const lngJitter = toSigned(8) * 0.02;
  return {
    lat: +(base.lat + latJitter).toFixed(6),
    lng: +(base.lng + lngJitter).toFixed(6),
  };
}

/**
 * Combined eligibility gate — used by ingestion and any admin/data path that
 * creates or promotes a Startup Radar record.
 *
 * A record is geographically eligible for Startup Radar when:
 *   - its stored coordinates (if any) are inside STARTUP_RADAR_BOUNDS, AND
 *   - its location/city text (if any) is Delhi NCR per the strict string rule.
 */
export function isStartupRadarLocationAllowed(input: {
  location?: string | null;
  area?: string | null;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}): boolean {
  const { latitude, longitude, location, city } = input;

  // Coordinates present but outside region → ineligible (definitive)
  if (latitude != null && longitude != null) {
    if (!isPointInStartupRadarRegion(latitude, longitude)) return false;
  }

  // Text evidence: at least one of location/city must be Delhi NCR
  const textEvidence =
    isDelhiNcrLocationString(location) || isDelhiNcrLocationString(city);

  // No text at all → rely on coordinates only (they passed the check above)
  if (!location && !city) return true;

  return textEvidence;
}