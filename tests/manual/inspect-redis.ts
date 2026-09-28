import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

import { getRedisClient } from "@/lib/redis";

async function main() {
  const redis = getRedisClient();
  if (!redis) {
    console.log("No Redis client available.");
    return;
  }
  console.log("Redis client connected:", redis.status);
  const keys = await redis.keys("*startup_radar*");
  console.log("Startup Radar Redis keys:", keys);
  for (const k of keys) {
    const ttl = await redis.ttl(k);
    const raw = await redis.get(k);
    const parsed = raw ? JSON.parse(raw) : null;
    const count = parsed?.data ? (Array.isArray(parsed.data) ? parsed.data.length : "not array") : "no data";
    console.log(`Key: ${k}, TTL: ${ttl}s, cachedAt: ${new Date(parsed?.cachedAt).toISOString()}, Count: ${count}`);
    if (parsed?.data && Array.isArray(parsed.data)) {
      const kpmg = parsed.data.filter((s: any) => s.name?.toLowerCase().includes("kpmg"));
      console.log(`  KPMG in ${k}: ${kpmg.length}`);
    }
  }
}

main().catch(console.error).finally(() => process.exit(0));
