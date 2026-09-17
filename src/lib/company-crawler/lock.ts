import { getRedisClient } from "../redis";

/**
 * Distributed Company Careers crawler lock.
 *
 * Guards the single-crawl-at-a-time invariant across:
 *  - the BullMQ worker (scheduled 8-hourly crawl + admin-triggered crawl)
 *  - concurrent worker instances / serverless processes
 *
 * Backed by Redis SET NX PX (atomic acquire with TTL) so a crashed worker
 * releases the lock automatically via expiry. When Redis is unavailable we
 * fall back to an in-memory lock that only guards the current process (dev
 * parity with queue.ts devActiveLocks; production must have Redis).
 *
 * The lock value is the CrawlerRun id so a stale lock can be traced back to
 * its owning run and so an owning process can re-enter deterministically.
 */

export const COMPANY_CRAWLER_LOCK_KEY = "company-crawler:lock";
export const COMPANY_CRAWLER_LOCK_TTL_MS = 30 * 60 * 1000; // 30 min safety TTL (crash safety)

const devLocks = new Map<string, { owner: string; expiresAt: number }>();

export interface LockCheckResult {
  acquired: boolean;
  owner: string | null;
  reason?: "ACQUIRED" | "ALREADY_HELD" | "REDIS_UNAVAILABLE" | "DEV_FALLBACK";
}

export async function acquireCompanyCrawlerLock(owner: string): Promise<LockCheckResult> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const result = await redis.set(
        COMPANY_CRAWLER_LOCK_KEY,
        owner,
        "PX",
        COMPANY_CRAWLER_LOCK_TTL_MS,
        "NX"
      );
      if (result === "OK") {
        return { acquired: true, owner, reason: "ACQUIRED" };
      }
      const currentOwner = await redis.get(COMPANY_CRAWLER_LOCK_KEY);
      return { acquired: false, owner: currentOwner || null, reason: "ALREADY_HELD" };
    } catch (err: any) {
      // Redis transient failure must NOT fail-open the concurrency guard.
      console.warn(`[Company Crawler Lock] Redis acquire failed: ${err?.message}`);
      return { acquired: false, owner: null, reason: "REDIS_UNAVAILABLE" };
    }
  }

  // Dev fallback: in-memory lock with TTL (single process only).
  const now = Date.now();
  const existing = devLocks.get(COMPANY_CRAWLER_LOCK_KEY);
  if (existing && existing.expiresAt > now && existing.owner !== owner) {
    return { acquired: false, owner: existing.owner, reason: "ALREADY_HELD" };
  }
  devLocks.set(COMPANY_CRAWLER_LOCK_KEY, { owner, expiresAt: now + COMPANY_CRAWLER_LOCK_TTL_MS });
  return { acquired: true, owner, reason: "DEV_FALLBACK" };
}

/** Extends the TTL of a lock we own while the crawl is healthy (heartbeat). */
export async function extendCompanyCrawlerLock(owner: string): Promise<boolean> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const result = await redis.eval(
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end",
        1,
        COMPANY_CRAWLER_LOCK_KEY,
        owner,
        String(COMPANY_CRAWLER_LOCK_TTL_MS)
      );
      return result === 1;
    } catch (err: any) {
      console.warn(`[Company Crawler Lock] Heartbeat extend failed: ${err?.message}`);
      return false;
    }
  }

  const entry = devLocks.get(COMPANY_CRAWLER_LOCK_KEY);
  if (entry && entry.owner === owner) {
    entry.expiresAt = Date.now() + COMPANY_CRAWLER_LOCK_TTL_MS;
    return true;
  }
  return false;
}

/** Releases a lock we own. Never removes a lock owned by someone else. */
export async function releaseCompanyCrawlerLock(owner: string): Promise<void> {
  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.eval(
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
        1,
        COMPANY_CRAWLER_LOCK_KEY,
        owner
      );
      return;
    } catch (err: any) {
      console.warn(`[Company Crawler Lock] Redis release failed: ${err?.message}`);
      return;
    }
  }

  const entry = devLocks.get(COMPANY_CRAWLER_LOCK_KEY);
  if (entry && entry.owner === owner) {
    devLocks.delete(COMPANY_CRAWLER_LOCK_KEY);
  }
}

export async function getCompanyCrawlerLockOwner(): Promise<string | null> {
  const redis = getRedisClient();
  if (redis) {
    try {
      return await redis.get(COMPANY_CRAWLER_LOCK_KEY);
    } catch {
      return null;
    }
  }
  const entry = devLocks.get(COMPANY_CRAWLER_LOCK_KEY);
  return entry && entry.expiresAt > Date.now() ? entry.owner : null;
}

/** Test-only: force the in-process fallback lock to expire (simulates TTL lapse / crashed worker). */
export function __forceExpireDevCompanyCrawlerLockForTests(): void {
  const entry = devLocks.get(COMPANY_CRAWLER_LOCK_KEY);
  if (entry) {
    devLocks.set(COMPANY_CRAWLER_LOCK_KEY, { owner: entry.owner, expiresAt: 0 });
  }
}