/**
 * Startup Radar Cache — Production-Grade
 *
 * Architecture:
 *   L1: Server in-memory (per-process, sub-ms)
 *   L2: Redis (shared across instances)
 *
 * Features:
 *   - 6-hour freshness TTL
 *   - Stale-while-revalidate (serve stale data while rebuilding)
 *   - Single-flight rebuild protection (no stampede)
 *   - Failed rebuild preserves last-known-good cache
 */

import { getRedisClient } from "../redis";

// ── Configuration ──────────────────────────────────────────────────────────

/** Freshness window: serve cached data as "fresh" for 6 hours */
const FRESH_TTL_MS = 6 * 60 * 60 * 1000;
const FRESH_TTL_SECONDS = 6 * 60 * 60;

/** Redis key for the public startup radar dataset */
// v3: coordinates for crawler startups now come exclusively from the verified
// location registry (legacy job-city centroids are no longer served).
// NOTE: rebuild functions passed to getOrRebuildPublicStartups MUST use the
// registry marker projection (see /api/map/startups buildPublicEntries) — a
// raw row projection would re-serve legacy centroid values from DB columns.
/** Redis key for the public startup radar dataset */
// v3: coordinates for crawler startups now come exclusively from the verified
// location registry (legacy job-city centroids are no longer served).
// NOTE: rebuild functions passed to getOrRebuildPublicStartups MUST use the
// registry marker projection (see /api/map/startups buildPublicEntries) — a
// raw row projection would re-serve legacy centroid values from DB columns.
const CACHE_KEY = "startup_radar:public_dataset:v3";
const VERSION_KEY = "startup_radar:public_dataset:version";

// ── In-Memory L1 Cache ─────────────────────────────────────────────────────

interface CacheEntry<T> {
  data: T;
  cachedAt: number;
}

let memoryCache: CacheEntry<any> | null = null;

// ── Rebuild Mutex ──────────────────────────────────────────────────────────

/** Prevents concurrent rebuilds (single-flight pattern) */
let rebuildPromise: Promise<any> | null = null;

// ── Public API ─────────────────────────────────────────────────────────────

/**
 * Retrieve the cached public startup dataset.
 * Returns the data if available (fresh or stale), null if no cache exists.
 */
export async function getCachedPublicStartups<T>(): Promise<T | null> {
  const redis = getRedisClient();

  // Cross-process validation: If Redis is available and we have an L1 in-memory cache,
  // ensure another worker hasn't invalidated the dataset since this worker cached it.
  if (redis && memoryCache) {
    try {
      const ver = await redis.get(VERSION_KEY);
      if (ver) {
        const verNum = parseInt(ver, 10);
        if (Number.isFinite(verNum) && verNum > memoryCache.cachedAt) {
          // L1 memoryCache is stale from another worker's invalidation/update
          memoryCache = null;
        }
      }
    } catch {
      // Preserve local L1 on transient Redis connection failure
    }
  }

  // L1: In-memory (instant)
  if (memoryCache) {
    return memoryCache.data as T;
  }

  // L2: Redis
  try {
    if (redis) {
      const raw = await redis.get(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CacheEntry<any>;
        // Sync to L1
        memoryCache = parsed;
        return parsed.data as T;
      }
    }
  } catch (err: any) {
    console.warn("[Startup Radar Cache] Redis read error:", err?.message || err);
  }

  return null;
}

/**
 * Check if the cached data is still fresh (< 6 hours old).
 */
export function isCacheFresh(): boolean {
  if (!memoryCache) return false;
  return Date.now() - memoryCache.cachedAt < FRESH_TTL_MS;
}

/**
 * Get the cache age in minutes (for diagnostics).
 */
export function getCacheAgeMinutes(): number {
  if (!memoryCache) return -1;
  return Math.round((Date.now() - memoryCache.cachedAt) / 60000);
}

/**
 * Retrieve cache metadata (cachedAt timestamp and item count).
 * Used for ultra-lightweight ETag and version freshness checks.
 */
export async function getPublicStartupsCacheMeta(): Promise<{ cachedAt: number; count: number }> {
  if (!memoryCache) {
    await getCachedPublicStartups();
  }
  if (memoryCache) {
    const count = Array.isArray(memoryCache.data) ? memoryCache.data.length : 0;
    return { cachedAt: memoryCache.cachedAt, count };
  }
  return { cachedAt: 0, count: 0 };
}

export function getSyncCacheMeta(): { cachedAt: number; count: number } {
  if (memoryCache) {
    const count = Array.isArray(memoryCache.data) ? memoryCache.data.length : 0;
    return { cachedAt: memoryCache.cachedAt, count };
  }
  return { cachedAt: 0, count: 0 };
}

/**
 * Store the public startup dataset in cache.
 * Writes to both L1 (memory) and L2 (Redis).
 */
export async function setCachedPublicStartups<T>(data: T): Promise<void> {
  // Never cache an empty dataset: an empty entry would pin an empty map for
  // the full TTL even after the DB is repopulated (stale-empty race).
  if (Array.isArray(data) && data.length === 0) {
    console.warn("[Startup Radar Cache] Refusing to cache empty dataset");
    return;
  }

  const now = Date.now();
  const entry: CacheEntry<T> = { data, cachedAt: now };

  // L1: In-memory
  memoryCache = entry;

  // L2: Redis
  try {
    const redis = getRedisClient();
    if (redis) {
      await redis.set(CACHE_KEY, JSON.stringify(entry), "EX", FRESH_TTL_SECONDS);
      await redis.set(VERSION_KEY, now.toString(), "EX", FRESH_TTL_SECONDS);
    }
  } catch (err: any) {
    console.warn("[Startup Radar Cache] Redis write error:", err?.message || err);
  }
}

/**
 * Invalidate all cache layers immediately.
 * Called when admin modifies public startup records.
 */
export async function invalidateStartupRadarCache(): Promise<void> {
  memoryCache = null;
  rebuildPromise = null;

  try {
    const redis = getRedisClient();
    if (redis) {
      await redis.del(CACHE_KEY);
      await redis.set(VERSION_KEY, Date.now().toString(), "EX", FRESH_TTL_SECONDS);
    }
  } catch (err: any) {
    console.warn("[Startup Radar Cache] Redis invalidate error:", err?.message || err);
  }

  try {
    const { revalidatePath } = await import("next/cache");
    revalidatePath("/startup-radar");
  } catch {
    // Ignore when running outside Next.js request context (e.g. standalone scripts)
  }
}

/**
 * Get or rebuild the public startup dataset with single-flight protection.
 *
 * - If cache is fresh → return immediately (0 DB queries)
 * - If cache is stale/missing → serve stale data + trigger background rebuild
 * - If no cache exists → rebuild synchronously (first load)
 * - Only ONE rebuild runs at a time (single-flight)
 * - Failed rebuild preserves the existing valid cache
 *
 * @param rebuildFn - The function that rebuilds the dataset from DB
 * @returns The cached or freshly built dataset
 */
export async function getOrRebuildPublicStartups<T>(
  rebuildFn: () => Promise<T>
): Promise<T | null> {
  // Check if we have any cached data (fresh or stale)
  const cached = await getCachedPublicStartups<T>();

  // If cache is fresh, return immediately
  if (cached && isCacheFresh()) {
    return cached;
  }

  // If cache exists but is stale, serve stale data and trigger background rebuild
  if (cached) {
    triggerBackgroundRebuild(rebuildFn);
    return cached;
  }

  // No cache at all — must rebuild synchronously (first load / cold start)
  return await rebuildWithProtection(rebuildFn);
}

/**
 * Trigger a non-blocking background rebuild.
 * If a rebuild is already in progress, skip (single-flight).
 */
function triggerBackgroundRebuild(rebuildFn: () => Promise<any>): void {
  if (rebuildPromise) return; // Already rebuilding

  rebuildWithProtection(rebuildFn).catch(() => {
    // Error already logged inside rebuildWithProtection
  });
}

/**
 * Execute a rebuild with single-flight protection.
 * - Only one rebuild runs at a time
 * - Failed rebuild preserves existing valid cache
 * - Never overwrites a valid cache with empty/failed data
 */
async function rebuildWithProtection<T>(rebuildFn: () => Promise<T>): Promise<T | null> {
  // If another rebuild is in progress, wait for it
  if (rebuildPromise) {
    try {
      return await rebuildPromise;
    } catch {
      return await getCachedPublicStartups<T>();
    }
  }

  // Start a new rebuild
  rebuildPromise = (async () => {
    try {
      console.log("[Startup Radar Cache] Rebuilding dataset...");
      const startTime = Date.now();
      const data = await rebuildFn();

      // Safety: never overwrite valid cache with empty data, and never cache
      // an empty dataset at all — an empty DB must not pin an empty map for
      // the full TTL once it is repopulated.
      if (!data || (Array.isArray(data) && data.length === 0)) {
        const existing = await getCachedPublicStartups<T>();
        if (existing && (Array.isArray(existing) ? existing.length > 0 : true)) {
          console.warn("[Startup Radar Cache] Rebuild returned empty data — preserving existing cache");
          return existing;
        }
        console.warn("[Startup Radar Cache] Rebuild returned empty data and no cache exists — serving empty without caching");
        return data;
      }

      await setCachedPublicStartups(data);
      const elapsed = Date.now() - startTime;
      console.log(`[Startup Radar Cache] Rebuild complete in ${elapsed}ms`);
      return data;
    } catch (err: any) {
      console.error("[Startup Radar Cache] Rebuild failed:", err);
      // Return stale cache if available
      const stale = await getCachedPublicStartups<T>();
      return stale;
    } finally {
      rebuildPromise = null;
    }
  })();

  return rebuildPromise;
}
