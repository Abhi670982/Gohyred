import "dotenv/config";
import { getRedisClient } from "../src/lib/redis";
import { invalidateStartupRadarCache } from "../src/lib/startup-radar/cache";

async function main() {
  const redis = getRedisClient();
  if (!redis) {
    console.log("no redis");
    return;
  }
  const existed = await redis.exists("startup_radar:public_dataset:v3");
  console.log("poisoned key existed:", existed === 1);
  await invalidateStartupRadarCache();
  const after = await redis.exists("startup_radar:public_dataset:v3");
  console.log("key after invalidation:", after === 1 ? "STILL PRESENT (bad)" : "deleted (correct)");
}

main().then(async () => {
  const redis = getRedisClient();
  if (redis) redis.disconnect();
  process.exit(0);
}).catch((e) => { console.error(e); process.exit(1); });
