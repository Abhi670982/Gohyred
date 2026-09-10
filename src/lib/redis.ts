/**
 * Lightweight shared Redis client (ioredis).
 *
 * Deliberately isolated from the heavy queue/crawler module graph (BullMQ,
 * pipeline, adapters) so that cache layers — Startup Radar, jobs, match,
 * suggestions — can talk to Redis without pulling crawler infrastructure into
 * their bundles (serverless cold start / memory).
 *
 * queue.ts reuses this same singleton for BullMQ connections, so there is
 * exactly ONE Redis connection per process.
 */

import IORedis from "ioredis";

let redisClient: IORedis | null = null;

export function getRedisClient(): IORedis | null {
  if (!redisClient && process.env.REDIS_URL) {
    try {
      redisClient = new IORedis(process.env.REDIS_URL, {
        maxRetriesPerRequest: 1,
        connectTimeout: 3000,
        // Support Upstash rediss:// connections smoothly
        tls: process.env.REDIS_URL.startsWith("rediss://") ? {} : undefined,
      });
      redisClient.on("error", (err) => {
        // Log clean error without exposing credentials
        console.warn(`[Redis] Redis connection error: ${err.message}`);
      });
    } catch (err: any) {
      console.warn(`[Redis] Failed to initialize Redis client: ${err.message}`);
      redisClient = null;
    }
  }
  return redisClient;
}