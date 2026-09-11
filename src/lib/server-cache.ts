/**
 * Universal Server-Side Cache Layer (In-Memory + Redis)
 *
 * Designed for:
 * 1. Zero unnecessary database queries (sub-millisecond RAM lookups)
 * 2. Absolute minimal database egress (PostgreSQL bandwidth < 2-3 MB/day)
 * 3. High-concurrency protection (Single-flight / Stampede protection)
 * 4. Robust fallback (Runs on memory if Redis is offline/unconfigured, syncs with Redis if present)
 */

import { getRedisClient } from './redis';

const MAX_MEMORY_ENTRIES = 5000;

interface MemoryCacheEntry {
  value: any;
  expiresAt: number;
}

const globalForServerCache = globalThis as unknown as {
  __gohyredServerMemoryCache?: Map<string, MemoryCacheEntry>;
  __gohyredInFlightPromises?: Map<string, Promise<any>>;
};

if (!globalForServerCache.__gohyredServerMemoryCache) {
  globalForServerCache.__gohyredServerMemoryCache = new Map();
}
if (!globalForServerCache.__gohyredInFlightPromises) {
  globalForServerCache.__gohyredInFlightPromises = new Map();
}

const memCache = globalForServerCache.__gohyredServerMemoryCache;
const inFlight = globalForServerCache.__gohyredInFlightPromises;

function pruneExpiredMemCache() {
  if (memCache.size <= MAX_MEMORY_ENTRIES) return;
  const now = Date.now();
  for (const [key, entry] of memCache.entries()) {
    if (now > entry.expiresAt) {
      memCache.delete(key);
    }
  }
  // If still too large, evict oldest
  if (memCache.size > MAX_MEMORY_ENTRIES) {
    const keysToDelete = Array.from(memCache.keys()).slice(0, 1000);
    for (const k of keysToDelete) {
      memCache.delete(k);
    }
  }
}

/**
 * Retrieve cached value by key. Checks in-memory first, then Redis if available.
 */
export async function getCache<T>(key: string): Promise<T | null> {
  const now = Date.now();
  const memEntry = memCache.get(key);
  if (memEntry) {
    if (now < memEntry.expiresAt) {
      return memEntry.value as T;
    }
    memCache.delete(key);
  }

  const redis = getRedisClient();
  if (redis) {
    try {
      const raw = await redis.get(key);
      if (raw) {
        const parsed = JSON.parse(raw) as T;
        // Populate local memory cache for instant next access (10s short TTL or remaining)
        memCache.set(key, { value: parsed, expiresAt: now + 30 * 1000 });
        return parsed;
      }
    } catch {
      // Redis fail safe
    }
  }

  return null;
}

/**
 * Set cache value with TTL in seconds.
 */
export async function setCache<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
  const expiresAt = Date.now() + ttlSeconds * 1000;
  memCache.set(key, { value, expiresAt });
  pruneExpiredMemCache();

  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch {
      // Redis fail safe
    }
  }
}

/**
 * Invalidate one or more cache keys from memory and Redis.
 */
export async function delCache(keys: string | string[]): Promise<void> {
  const keyList = Array.isArray(keys) ? keys : [keys];
  for (const k of keyList) {
    memCache.delete(k);
  }

  const redis = getRedisClient();
  if (redis && keyList.length > 0) {
    try {
      await redis.del(...keyList);
    } catch {
      // Redis fail safe
    }
  }
}

/**
 * Single-flight wrapped fetch:
 * If 500 requests hit simultaneously for the same key, ONLY ONE runs the fetcher,
 * saving database egress and connection pool from exhaustion.
 */
export async function getOrSetCache<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>
): Promise<T> {
  // 1. Check existing cache
  const cached = await getCache<T>(key);
  if (cached !== null && cached !== undefined) {
    return cached;
  }

  // 2. Check if a request for this key is already running (Single-Flight Stampede Protection)
  const existingPromise = inFlight.get(key);
  if (existingPromise) {
    return existingPromise as Promise<T>;
  }

  // 3. Launch single request
  const promise = (async () => {
    try {
      const freshData = await fetcher();
      if (freshData !== null && freshData !== undefined) {
        await setCache(key, freshData, ttlSeconds);
      }
      return freshData;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}
