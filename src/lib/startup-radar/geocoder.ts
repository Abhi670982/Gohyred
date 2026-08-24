/**
 * Geocoding Service for GoHyred Startup Radar
 *
 * Uses Nominatim (OpenStreetMap) for geocoding — no API key required.
 * Designed to be safe, rate-limited, and persisted (never geocodes on every request).
 *
 * Usage:
 *   const result = await geocodeStartup("123 MG Road, Gurugram, India");
 *   // { latitude: 28.4595, longitude: 77.0266, formattedAddress: "..." }
 *
 * Coordinates are persisted in the Startup table. Only startups with
 * latitude=null are eligible for geocoding.
 */

const NOMINATIM_BASE = "https://nominatim.openstreetmap.org";
const USER_AGENT = "GoHyred-StartupRadar/1.0 (https://gohyred.com)";
const RATE_LIMIT_MS = 1100; // Nominatim requires max 1 req/sec
const GEOCODE_TIMEOUT_MS = 8000;

interface GeocodeResult {
  latitude: number;
  longitude: number;
  formattedAddress: string | null;
  confidence: number; // 0-1
}

let lastRequestTime = 0;

/**
 * Rate-limited delay to respect Nominatim's 1 req/sec policy.
 */
async function rateLimitWait(): Promise<void> {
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
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/**
 * Geocode a location string to latitude/longitude using Nominatim.
 *
 * @param location - Free-text location (e.g. "MG Road, Gurugram, India")
 * @param city - Optional city hint for better results
 * @returns GeocodeResult or null if geocoding fails
 */
export async function geocodeLocation(
  location: string | null | undefined,
  city: string | null | undefined
): Promise<GeocodeResult | null> {
  const query = buildGeocodeQuery(location, city);
  if (!query) return null;

  await rateLimitWait();

  try {
    const params = new URLSearchParams({
      q: query,
      format: "json",
      limit: "1",
      addressdetails: "1",
      countrycodes: "in", // Prioritize India for Delhi NCR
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
      formattedAddress: first.display_name || null,
      confidence: 0.8, // Nominatim doesn't return a confidence score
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

/**
 * Build a geocode query string from location + city.
 */
function buildGeocodeQuery(
  location: string | null | undefined,
  city: string | null | undefined
): string | null {
  const parts: string[] = [];

  if (location) {
    parts.push(location.trim());
  }
  if (city) {
    const cityLower = city.toLowerCase();
    // Only append city if it's not already in the location string
    if (!location || !location.toLowerCase().includes(cityLower)) {
      parts.push(city.trim());
    }
  }

  // Always append India for Delhi NCR context
  parts.push("India");

  const query = parts.join(", ").trim();
  return query.length > 3 ? query : null;
}

/**
 * Batch-geocode multiple startups. Updates the database directly.
 * Returns the count of successfully geocoded startups.
 *
 * Only processes startups where latitude IS NULL.
 */
export async function batchGeocodeStartups(
  limit: number = 20
): Promise<{ geocoded: number; failed: number; skipped: number }> {
  const { prisma } = await import("@/lib/prisma");

  const startups = await prisma.startup.findMany({
    where: {
      latitude: null,
      longitude: null,
    },
    take: limit,
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      location: true,
      area: true,
      city: true,
    },
  });

  let geocoded = 0;
  let failed = 0;
  let skipped = 0;

  for (const startup of startups) {
    const locationString = [startup.location, startup.area, startup.city]
      .filter(Boolean)
      .join(", ");

    if (!locationString) {
      skipped++;
      continue;
    }

    const result = await geocodeLocation(locationString, startup.city);

    if (result && validateCoordinates(result.latitude, result.longitude)) {
      await prisma.startup.update({
        where: { id: startup.id },
        data: {
          latitude: result.latitude,
          longitude: result.longitude,
        },
      });
      geocoded++;
    } else {
      failed++;
    }
  }

  return { geocoded, failed, skipped };
}
