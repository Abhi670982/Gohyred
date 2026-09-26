/**
 * Startup Radar — Real Discovery Source: eChai Delhi-NCR Startup Grid
 *
 * Fetches and parses the live eChai Delhi-NCR Startup Grid directory
 * (https://echai.ventures/grid/delhi), extracting structured startup records,
 * domain/website references, sectors, and local area context.
 *
 * Adheres to Phase 4B Discovery Source specifications:
 * - Bounded fetching with timeout and retry safety
 * - HTML data attribute extraction (extracts embedded structured dataset)
 * - Kind filtering (filters exclusively for startups)
 * - Preserves provenance (externalSourceId, sourceUrl, confidence)
 * - Emits clean RawDiscoveryItem[] without touching database or guessing coordinates
 */

import type { StartupDiscoverySource, RawDiscoveryItem, DiscoveryInput } from "../types";

const ECHAI_DELHI_GRID_URL = "https://echai.ventures/grid/delhi";
const REQUEST_TIMEOUT_MS = 12000;
const MAX_RETRIES = 2;

interface EchaiRawPoint {
  id?: number;
  slug?: string;
  name?: string;
  kind?: string;
  kind_label?: string | null;
  tagline?: string | null;
  line?: string | null;
  area?: string | null;
  street?: string | null;
  sectors?: string[];
  website?: string | null;
  icon?: string | null;
  mark?: string | null;
  place_id?: string | null;
  path?: string | null;
  lat?: number | null;
  lng?: number | null;
}

function unescapeHtml(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'");
}

export class EchaiDelhiNcrSource implements StartupDiscoverySource {
  id = "echai_delhi_grid";
  name = "eChai Delhi-NCR Startup Grid";
  description = "Live startup directory from eChai Delhi-NCR Grid featuring local tech startups, D2C brands, and deeptech ventures.";

  async discover(input?: DiscoveryInput): Promise<RawDiscoveryItem[]> {
    const limit = input?.limit && input.limit > 0 ? Math.min(input.limit, 200) : 50;

    let html = "";
    let lastError: any = null;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

        const res = await fetch(ECHAI_DELHI_GRID_URL, {
          signal: controller.signal,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 JobFusionRadar/1.0",
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          },
        });
        clearTimeout(timer);

        if (!res.ok) {
          throw new Error(`eChai server returned HTTP ${res.status} ${res.statusText}`);
        }

        html = await res.text();
        break;
      } catch (err: any) {
        lastError = err;
        console.warn(`[EchaiDelhiNcrSource] Fetch attempt ${attempt + 1}/${MAX_RETRIES + 1} failed:`, err?.message || err);
        if (attempt < MAX_RETRIES) {
          await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
        }
      }
    }

    if (!html) {
      throw new Error(
        `Failed to retrieve eChai Delhi-NCR Grid after ${MAX_RETRIES + 1} attempts: ${lastError?.message || "Unknown error"}`
      );
    }

    // Extract structured JSON embedded in the data-ecosystem-points-value attribute
    const marker = 'data-ecosystem-points-value="';
    const startIndex = html.indexOf(marker);

    if (startIndex === -1) {
      throw new Error(
        "Could not locate structured dataset 'data-ecosystem-points-value' in eChai Delhi page HTML. The page structure may have changed."
      );
    }

    const jsonStart = startIndex + marker.length;
    const jsonEnd = html.indexOf('"', jsonStart);
    if (jsonEnd === -1) {
      throw new Error("Malformed JSON attribute in eChai Delhi page HTML.");
    }

    const rawAttr = html.substring(jsonStart, jsonEnd);
    const unescaped = unescapeHtml(rawAttr);

    let rawPoints: EchaiRawPoint[] = [];
    try {
      rawPoints = JSON.parse(unescaped);
    } catch (parseErr: any) {
      throw new Error(`Failed to parse structured JSON from eChai Delhi page: ${parseErr?.message || parseErr}`);
    }

    if (!Array.isArray(rawPoints)) {
      throw new Error(`Unexpected eChai data structure: expected array, got ${typeof rawPoints}`);
    }

    console.log(`[EchaiDelhiNcrSource] Successfully extracted ${rawPoints.length} total ecosystem points from eChai.`);

    // Filter exclusively for startup entities
    const startupPoints = rawPoints.filter((point) => point && point.name && point.kind === "startup");

    console.log(`[EchaiDelhiNcrSource] Found ${startupPoints.length} startup items in eChai dataset.`);

    // Map to bounded RawDiscoveryItem[]
    const rawItems: RawDiscoveryItem[] = [];

    for (const point of startupPoints) {
      if (rawItems.length >= limit) {
        break;
      }

      const name = point.name?.trim();
      if (!name) continue;

      const website = point.website?.trim() || null;
      const area = point.area?.trim() || null;
      const sectors = Array.isArray(point.sectors) && point.sectors.length > 0
        ? point.sectors.join(", ")
        : (point.kind_label || "Technology");

      const description = point.tagline?.trim() || point.line?.trim() || null;
      const externalSourceId = point.id ? `echai-${point.id}` : (point.slug ? `echai-${point.slug}` : null);
      const sourceUrl = point.path
        ? `https://echai.ventures${point.path}`
        : (point.slug ? `https://echai.ventures/grid/delhi/${point.slug}` : ECHAI_DELHI_GRID_URL);

      // Discovery confidence: higher if valid website is provided
      const confidence = website ? 0.90 : 0.80;

      rawItems.push({
        name,
        website,
        city: "Delhi NCR",
        area,
        sector: sectors,
        description,
        logoUrl: point.icon || point.mark || null,
        externalSourceId,
        sourceUrl,
        confidence,
        rawMetadata: {
          echaiId: point.id,
          slug: point.slug,
          kind: point.kind,
          sectors: point.sectors,
          area: point.area,
          placeId: point.place_id,
        },
      });
    }

    console.log(`[EchaiDelhiNcrSource] Returning ${rawItems.length} bounded discovery items.`);
    return rawItems;
  }
}
