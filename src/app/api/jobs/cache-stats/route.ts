import { NextResponse } from "next/server";
import { getJobsCacheStats, getJobsVersion, getSourceVersion } from "@/lib/jobs-cache";
import { getRedisClient } from "@/lib/queue";

export const dynamic = "force-dynamic";

/**
 * GET /api/jobs/cache-stats
 * 
 * Observability endpoint — returns cache metrics, versions, and Redis status.
 * Intended for internal/admin monitoring. Does NOT expose secrets or user data.
 */
export async function GET() {
  try {
    const redis = getRedisClient();
    
    // Get cache metrics (resets counters after read)
    const stats = await getJobsCacheStats();
    
    // Get all versions
    const [globalVersion, careersVersion, portalsVersion] = await Promise.all([
      getJobsVersion(),
      getSourceVersion("careers"),
      getSourceVersion("portals"),
    ]);
    
    // Get Redis memory info if available
    let redisMemory: string | null = null;
    let redisKeys: number | null = null;
    if (redis) {
      try {
        const info = await redis.info("memory");
        const memMatch = info.match(/used_memory_human:(\S+)/);
        redisMemory = memMatch ? memMatch[1] : null;
        redisKeys = await redis.dbsize();
      } catch {}
    }
    
    return NextResponse.json({
      success: true,
      versions: {
        global: globalVersion,
        careers: careersVersion,
        portals: portalsVersion,
      },
      metrics: stats.metrics,
      redis: {
        connected: stats.redisConnected,
        memory: redisMemory,
        totalKeys: redisKeys,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to get cache stats";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
