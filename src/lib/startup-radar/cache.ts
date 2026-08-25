import { getRedisClient } from "../queue";

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes in milliseconds
const CACHE_TTL_SECONDS = 300; // 5 minutes in seconds
const STARTUP_RADAR_CACHE_KEY = "startup_radar:public_dataset:v1";

interface InMemoryCacheEntry<T> {
  data: T;
  cachedAt: number;
}

// In-Memory process cache for instant local response
let inMemoryCache: InMemoryCacheEntry<any> | null = null;

/**
 * Retrieves the cached public Startup Radar dataset if age < 5 minutes.
 * Checks local in-memory cache first, then Redis if configured.
 */
export async function getCachedPublicStartups<T>(): Promise<T | null> {
  const now = Date.now();

  // 1. Check in-memory process cache
  if (inMemoryCache && (now - inMemoryCache.cachedAt) < CACHE_TTL_MS) {
    return inMemoryCache.data as T;
  }

  // 2. Check Redis if available
  try {
    const redis = getRedisClient();
    if (redis) {
      const cachedString = await redis.get(STARTUP_RADAR_CACHE_KEY);
      if (cachedString) {
        const parsed = JSON.parse(cachedString);
        // Sync into local process cache for sub-millisecond local reads
        inMemoryCache = { data: parsed, cachedAt: now };
        return parsed as T;
      }
    }
  } catch (err: any) {
    console.warn("[Startup Radar Cache] Redis read error:", err?.message || err);
  }

  return null;
}

/**
 * Stores the public Startup Radar dataset in cache with a 5-minute maximum TTL.
 */
export async function setCachedPublicStartups<T>(data: T): Promise<void> {
  const now = Date.now();

  // Set local process cache
  inMemoryCache = { data, cachedAt: now };

  // Set Redis cache if available
  try {
    const redis = getRedisClient();
    if (redis) {
      await redis.set(STARTUP_RADAR_CACHE_KEY, JSON.stringify(data), "EX", CACHE_TTL_SECONDS);
    }
  } catch (err: any) {
    console.warn("[Startup Radar Cache] Redis write error:", err?.message || err);
  }
}

/**
 * Invalidates the public Startup Radar dataset cache immediately.
 * Called when an admin approves or modifies public startup records.
 */
export async function invalidateStartupRadarCache(): Promise<void> {
  inMemoryCache = null;

  try {
    const redis = getRedisClient();
    if (redis) {
      await redis.del(STARTUP_RADAR_CACHE_KEY);
    }
  } catch (err: any) {
    console.warn("[Startup Radar Cache] Redis invalidate error:", err?.message || err);
  }
}
