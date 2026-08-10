/**
 * In-memory sliding window rate limiter for authentication endpoints and sensitive API operations.
 * Requires zero external infrastructure (Redis-compatible fallback if REDIS_URL is unavailable).
 */

interface RateLimitEntry {
  timestamps: number[];
}

const rateLimitStore = new Map<string, RateLimitEntry>();

// Cleanup stale entries every 5 minutes
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of rateLimitStore.entries()) {
      const validTimestamps = entry.timestamps.filter((ts) => now - ts < 15 * 60 * 1000);
      if (validTimestamps.length === 0) {
        rateLimitStore.delete(key);
      } else {
        rateLimitStore.set(key, { timestamps: validTimestamps });
      }
    }
  }, 5 * 60 * 1000).unref?.();
}

export interface RateLimitResult {
  isAllowed: boolean;
  limit: number;
  remaining: number;
  resetMs: number;
}

/**
 * Checks if a given key (IP, user ID, or endpoint key) exceeds the allowed rate limit within a sliding time window.
 * 
 * @param key Unique key to identify caller (e.g. `login:${ip}`)
 * @param limit Maximum allowed requests per window (default 10)
 * @param windowMs Time window in milliseconds (default 60,000ms = 1 minute)
 */
export function checkRateLimit(
  key: string,
  limit = 10,
  windowMs = 60 * 1000
): RateLimitResult {
  const now = Date.now();
  const entry = rateLimitStore.get(key) || { timestamps: [] };

  // Filter timestamps within the current sliding window
  const validTimestamps = entry.timestamps.filter((ts) => now - ts < windowMs);

  if (validTimestamps.length >= limit) {
    const oldestTimestamp = validTimestamps[0];
    const resetMs = windowMs - (now - oldestTimestamp);
    return {
      isAllowed: false,
      limit,
      remaining: 0,
      resetMs: Math.max(resetMs, 1000),
    };
  }

  validTimestamps.push(now);
  rateLimitStore.set(key, { timestamps: validTimestamps });

  return {
    isAllowed: true,
    limit,
    remaining: limit - validTimestamps.length,
    resetMs: windowMs,
  };
}

/**
 * Resets rate limit tracking for a specific key (e.g., after successful authentication).
 */
export function resetRateLimit(key: string): void {
  rateLimitStore.delete(key);
}
