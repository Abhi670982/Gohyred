/**
 * Geocoding Service for GoHyred Startup Radar
 *
 * Provides a clean GeocoderProvider abstraction supporting:
 * - Nominatim (OpenStreetMap) — rate-limited to 1 req/s per usage policy, India-scoped
 * - Photon (Komoot OSM) — fallback provider for Indian sector-grid addresses
 * - MapmyIndia / Commercial — optional provider when API keys are provisioned
 *
 * IMPORTANT: this module is deliberately POLICY-FREE. It geocodes whatever
 * full street address it is given (India-first via countrycodes=in). It does
 * NOT decide what is a company location, does NOT geocode city names, and does
 * NOT gate results to Delhi NCR — precision, verification and NCR-eligibility
 * are decided by location-registry.ts / address.ts.
 */

const NOMINATIM_BASE = "https://nominatim.openstreetmap.org";
const USER_AGENT = "GoHyred-StartupRadar/1.0 (https://gohyred.com)";
const RATE_LIMIT_MS = 1100; // Nominatim requires max 1 req/sec
const GEOCODE_TIMEOUT_MS = 8000;

export interface GeocodeResult {
  latitude: number;
  longitude: number;
  displayName: string | null;
  /** Feature class of the top hit (road/building/hamlet/city …). */
  category: string | null;
  provider?: string;
}

/** Standard Geocoder Provider interface for Phase 5. */
export interface GeocoderProvider {
  id: string;
  name: string;
  geocode(fullAddress: string, context?: { knownCity?: string | null }): Promise<GeocodeResult | null>;
}

let lastRequestTime = 0;

/** Rate-limited delay to respect Nominatim's 1 req/sec policy. */
export async function rateLimitWait(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  if (elapsed < RATE_LIMIT_MS) {
    await new Promise((r) => setTimeout(r, RATE_LIMIT_MS - elapsed));
  }
  lastRequestTime = Date.now();
}

/**
 * Validate that lat/lng are within valid geographic bounds.
 */
export function validateCoordinates(lat: number, lng: number): boolean {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/**
 * Primary Nominatim Geocoder Implementation.
 */
export class NominatimGeocoderProvider implements GeocoderProvider {
  id = "nominatim";
  name = "Nominatim (OpenStreetMap)";

  async geocode(fullAddress: string): Promise<GeocodeResult | null> {
    const query = (fullAddress || "").trim().replace(/\s+/g, " ");
    if (query.length < 8) return null;

    await rateLimitWait();

    try {
      const params = new URLSearchParams({
        q: query,
        format: "json",
        limit: "1",
        addressdetails: "1",
        countrycodes: "in", // India-first
      });

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), GEOCODE_TIMEOUT_MS);

      const response = await fetch(`${NOMINATIM_BASE}/search?${params}`, {
        headers: { "User-Agent": USER_AGENT },
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!response.ok) {
        console.warn(`[Geocoder] Nominatim returned ${response.status}`);
        return null;
      }

      const results = await response.json();
      if (!Array.isArray(results) || results.length === 0) {
        return null;
      }

      const first = results[0];
      const lat = parseFloat(first.lat);
      const lng = parseFloat(first.lon);

      if (!validateCoordinates(lat, lng)) {
        return null;
      }

      return {
        latitude: lat,
        longitude: lng,
        displayName: first.display_name || null,
        category: first.type || first.class || null,
        provider: "nominatim",
      };
    } catch (err: any) {
      if (err.name === "AbortError") {
        console.warn("[Geocoder] Request timed out");
      } else {
        console.error("[Geocoder] Error:", err.message || err);
      }
      return null;
    }
  }
}

export const defaultNominatimGeocoder = new NominatimGeocoderProvider();

/**
 * Backward-compatible helper function.
 */
export async function geocodeAddress(fullAddress: string): Promise<GeocodeResult | null> {
  return defaultNominatimGeocoder.geocode(fullAddress);
}
