/**
 * Startup Radar Independent Synchronization Service
 *
 * Provides a dedicated, decoupled synchronization engine for Startup Radar.
 * Completely detached from job crawlers.
 *
 * Flow:
 *   1. Distributed Lock (Redis SET NX PX with dev in-process fallback)
 *   2. Startup Discovery & Creation from recent jobs (ingestStartupsFromJobs)
 *   3. Location Enrichment Registration (ensurePendingEnrichment)
 *   4. Active Job Count Refresh (refreshAllActiveJobCounts)
 *   5. Cache Invalidation (automatic if records changed)
 *   6. Release Lock & Report Telemetry
 */

import { getRedisClient } from "@/lib/redis";
import {
  ingestStartupsFromJobs,
  refreshAllActiveJobCounts,
} from "./startup-ingestion";

export const STARTUP_RADAR_SYNC_LOCK_KEY = "startup-radar:sync:lock";
export const STARTUP_RADAR_SYNC_LOCK_TTL_SECONDS = 15 * 60; // 15 minutes safety cap

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

// In-process fallback when Redis is absent (local development)
let devLockActive = false;
let devLockOwner: string | null = null;

export interface StartupRadarSyncOptions {
  targetCompanies?: string[];
  skipDiscovery?: boolean;
  skipRecount?: boolean;
  triggeredBy?: string;
}

export interface StartupRadarSyncResult {
  success: boolean;
  reason?: string;
  durationMs: number;
  startupsCreated: number;
  startupsSkipped: number;
  enrichmentQueued: number;
  activeJobCountsUpdated: number;
  errors: number;
}

/**
 * Acquire distributed lock for Startup Radar sync.
 */
export async function acquireStartupRadarSyncLock(
  ownerId: string
): Promise<{ acquired: boolean; release: () => Promise<void> }> {
  const redis = getRedisClient();

  if (redis) {
    try {
      const ok = await redis.set(
        STARTUP_RADAR_SYNC_LOCK_KEY,
        ownerId,
        "EX",
        STARTUP_RADAR_SYNC_LOCK_TTL_SECONDS,
        "NX"
      );

      if (ok === "OK") {
        return {
          acquired: true,
          release: async () => {
            try {
              await redis.eval(RELEASE_LOCK_LUA, 1, STARTUP_RADAR_SYNC_LOCK_KEY, ownerId);
            } catch {
              /* lock expires automatically via TTL */
            }
          },
        };
      }

      return {
        acquired: false,
        release: async () => {},
      };
    } catch (err: any) {
      console.warn(`[Startup Radar Sync] Redis lock check failed (${err?.message}) — falling back to in-proc guard.`);
    }
  }

  // In-process fallback
  if (devLockActive) {
    return {
      acquired: false,
      release: async () => {},
    };
  }

  devLockActive = true;
  devLockOwner = ownerId;

  return {
    acquired: true,
    release: async () => {
      devLockActive = false;
      devLockOwner = null;
    },
  };
}

/**
 * Primary synchronization entry point.
 * Independent from all crawlers.
 */
export async function runStartupRadarSync(
  options: StartupRadarSyncOptions = {}
): Promise<StartupRadarSyncResult> {
  const startedAt = Date.now();
  const ownerId = `sync-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const triggeredBy = options.triggeredBy || "SCHEDULED";

  console.log(`[Startup Radar Sync] Initiating synchronization (trigger: ${triggeredBy})...`);

  const lock = await acquireStartupRadarSyncLock(ownerId);
  if (!lock.acquired) {
    console.log("[Startup Radar Sync] Another synchronization is already in progress — exiting to prevent duplicate execution.");
    return {
      success: false,
      reason: "ALREADY_IN_PROGRESS",
      durationMs: Date.now() - startedAt,
      startupsCreated: 0,
      startupsSkipped: 0,
      enrichmentQueued: 0,
      activeJobCountsUpdated: 0,
      errors: 0,
    };
  }

  let startupsCreated = 0;
  let startupsSkipped = 0;
  let enrichmentQueued = 0;
  let activeJobCountsUpdated = 0;
  let errors = 0;

  try {
    // ── Step 1: Startup Discovery from persisted jobs ─────────────────────────
    if (!options.skipDiscovery) {
      console.log("[Startup Radar Sync] Phase 1: Discovering startups from recent jobs...");
      const ingestRes = await ingestStartupsFromJobs();
      startupsCreated = ingestRes.created;
      startupsSkipped = ingestRes.skipped;
      enrichmentQueued = ingestRes.enrichmentQueued;
      errors += ingestRes.errors;
      console.log(
        `[Startup Radar Sync] Phase 1 complete: ${startupsCreated} created, ${startupsSkipped} skipped, ${enrichmentQueued} queued for enrichment, ${errors} errors.`
      );
    } else {
      console.log("[Startup Radar Sync] Phase 1 skipped by options.");
    }

    // ── Step 2: Active Job Count Refresh ─────────────────────────────────────
    if (!options.skipRecount) {
      console.log("[Startup Radar Sync] Phase 2: Refreshing activeJobCount...");
      const recountRes = await refreshAllActiveJobCounts(options.targetCompanies);
      activeJobCountsUpdated = recountRes.updated;
      console.log(`[Startup Radar Sync] Phase 2 complete: ${activeJobCountsUpdated} startups updated.`);
    } else {
      console.log("[Startup Radar Sync] Phase 2 skipped by options.");
    }

    const durationMs = Date.now() - startedAt;
    console.log(`[Startup Radar Sync] Synchronization complete in ${(durationMs / 1000).toFixed(1)}s.`);

    return {
      success: true,
      durationMs,
      startupsCreated,
      startupsSkipped,
      enrichmentQueued,
      activeJobCountsUpdated,
      errors,
    };
  } catch (err: any) {
    const durationMs = Date.now() - startedAt;
    console.error("[Startup Radar Sync Error]:", err?.message || err);
    return {
      success: false,
      reason: err?.message || String(err),
      durationMs,
      startupsCreated,
      startupsSkipped,
      enrichmentQueued,
      activeJobCountsUpdated,
      errors: errors + 1,
    };
  } finally {
    await lock.release();
  }
}

