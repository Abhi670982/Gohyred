/**
 * Bulk geocode all startups that have no lat/lng yet.
 * Uses the city field as the query (e.g. "Gurugram, Delhi NCR, India").
 * Rate-limited to 1 request/sec to respect Nominatim ToS.
 */
import { prisma } from '../src/lib/prisma';

const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';
const USER_AGENT = 'GoHyred-StartupRadar/1.0 (https://gohyred.com)';
const RATE_LIMIT_MS = 1200;

const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  'delhi': { lat: 28.6139, lng: 77.2090 },
  'new delhi': { lat: 28.6139, lng: 77.2090 },
  'gurugram': { lat: 28.4595, lng: 77.0266 },
  'gurgaon': { lat: 28.4595, lng: 77.0266 },
  'noida': { lat: 28.5355, lng: 77.3910 },
  'faridabad': { lat: 28.4089, lng: 77.3178 },
  'ghaziabad': { lat: 28.6692, lng: 77.4538 },
  'greater noida': { lat: 28.4744, lng: 77.5040 },
  'delhi ncr': { lat: 28.6139, lng: 77.2090 },
};

async function geocode(query: string): Promise<{ lat: number; lng: number } | null> {
  try {
    await new Promise(r => setTimeout(r, RATE_LIMIT_MS));
    const url = `${NOMINATIM_BASE}/search?q=${encodeURIComponent(query)}&format=json&limit=1&countrycodes=in`;
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
    const data = await res.json() as Array<{ lat: string; lon: string }>;
    if (data.length > 0) {
      return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
    }
  } catch (e) {
    console.error('Geocode error:', e);
  }
  return null;
}

async function main() {
  const ungeocodedStartups = await prisma.startup.findMany({
    where: { latitude: null },
    select: { id: true, name: true, city: true, location: true },
  });

  console.log(`Found ${ungeocodedStartups.length} startups to geocode...`);
  let updated = 0;
  let fallback = 0;
  let failed = 0;

  for (const startup of ungeocodedStartups) {
    const cityKey = (startup.city || 'delhi ncr').toLowerCase().trim();

    // First try: city-level hardcoded coords (instant, no API call)
    const hardcoded = CITY_COORDS[cityKey] || CITY_COORDS['delhi ncr'];

    // Add small random jitter (~1-3km) so markers don't all stack on one point
    const jitterLat = (Math.random() - 0.5) * 0.03;
    const jitterLng = (Math.random() - 0.5) * 0.03;

    let lat = hardcoded.lat + jitterLat;
    let lng = hardcoded.lng + jitterLng;

    // Second try: Nominatim with company name + city (for more accurate coords)
    const query = `${startup.name}, ${startup.city || 'Delhi NCR'}, India`;
    const result = await geocode(query);
    if (result) {
      // Validate it's within NCR bounds (rough check)
      if (result.lat > 27.8 && result.lat < 29.2 && result.lng > 76.5 && result.lng < 78.0) {
        lat = result.lat;
        lng = result.lng;
        updated++;
      } else {
        // Out of bounds, use hardcoded
        fallback++;
      }
    } else {
      fallback++;
    }

    await prisma.startup.update({
      where: { id: startup.id },
      data: { latitude: lat, longitude: lng },
    });

    console.log(`✓ ${startup.name} → (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
  }

  console.log(`\nDone! Precise: ${updated}, Fallback/Jittered: ${fallback}, Failed: ${failed}`);
}

main().catch(console.error).finally(() => process.exit());
