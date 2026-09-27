/**
 * Startup Radar — Geocode cache
 *
 * Persists geocoder results so identical ADDRESSES are geocoded once. The
 * cache key is the normalized FULL ADDRESS (street + locality + region +
 * PIN), never a bare city. Different addresses therefore never share a
 * coordinate; the same address (e.g. re-enrichment runs / re-crawls) is
 * reused — including across startups that genuinely share a building.
 *
 * Tiered Cache Architecture:
 * - L1: In-Memory Map (instant hits, persists during worker/process lifetime)
 * - L2: Redis Cache (90-day TTL, distributed across processes)
 */

import { createHash } from "node:crypto";
import { getRedisClient } from "../redis";
import { normalizeAddressForKey } from "./address";

const CACHE_KEY_PREFIX = "startup_radar:geocode:v1:";
const CACHE_TTL_SECONDS = 90 * 24 * 60 * 60; // 90 days — addresses rarely move

/** In-memory L1 cache map fallback */
const l1GeocodeCache = new Map<string, GeocodeCacheValue>();

/** Which geocoding provider produced this result. */
export type GeocodeProvider = "nominatim" | "photon" | "mapmyindia";

export interface GeocodeCacheValue {
  latitude: number;
  longitude: number;
  displayName: string | null;
  category: string | null;
  cachedAt: number;
  /**
   * Which provider resolved this address. Absent in legacy entries (treat as
   * "nominatim"). Never used for cache-key derivation — only for diagnostics
   * and the controlled-test report.
   */
  provider?: GeocodeProvider;
}

/** Derive the cache key from a normalized full address (street-level). */
export function geocodeCacheKey(fullAddress: string): string {
  const normalized = normalizeAddressForKey(fullAddress);
  const hash = createHash("sha256").update(normalized || "empty").digest("hex");
  return `${CACHE_KEY_PREFIX}${hash}`;
}

export async function getCachedGeocode(fullAddress: string): Promise<GeocodeCacheValue | null> {
  const key = geocodeCacheKey(fullAddress);

  // 1. Check L1 in-memory cache
  if (l1GeocodeCache.has(key)) {
    return l1GeocodeCache.get(key)!;
  }

  // 2. Check L2 Redis cache
  try {
    const redis = getRedisClient();
    if (!redis) return null;
    const raw = await redis.get(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GeocodeCacheValue;
    if (typeof parsed.latitude !== "number" || typeof parsed.longitude !== "number") return null;
    // Back-fill provider for legacy entries (written before the field existed).
    if (!parsed.provider) parsed.provider = "nominatim";

    // Populate L1 cache
    l1GeocodeCache.set(key, parsed);
    return parsed;
  } catch (err: any) {
    console.warn("[Geocode Cache] read error:", err?.message || err);
    return null;
  }
}

export async function setCachedGeocode(
  fullAddress: string,
  value: Omit<GeocodeCacheValue, "cachedAt">
): Promise<void> {
  const key = geocodeCacheKey(fullAddress);
  const entry: GeocodeCacheValue = { ...value, cachedAt: Date.now() };

  // Write to L1 in-memory cache
  l1GeocodeCache.set(key, entry);

  // Write to L2 Redis cache
  try {
    const redis = getRedisClient();
    if (!redis) return;
    await redis.set(key, JSON.stringify(entry), "EX", CACHE_TTL_SECONDS);
  } catch (err: any) {
    console.warn("[Geocode Cache] write error:", err?.message || err);
  }
}
