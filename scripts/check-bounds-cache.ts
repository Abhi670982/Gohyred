import "dotenv/config";
import { REGIONS } from "../src/lib/startup-radar/constants";
import { getRedisClient } from "../src/lib/redis";

async function main() {
  const [south, west, north, east] = REGIONS["Delhi NCR"].bounds;
  const lat = 28.5953725, lng = 77.3793221; // Flexsin marker
  console.log("NCR bounds:", { south, west, north, east });
  console.log("Flexsin in NCR:", lat >= south && lat <= north && lng >= west && lng <= east);

  const redis = getRedisClient();
  if (!redis) {
    console.log("Redis unavailable (dev no-op mode) — cache check skipped.");
    return;
  }
  const raw = await redis.get("startup_radar:public_dataset:v3");
  if (!raw) {
    console.log("Radar cache key absent — next /api/map/startups request rebuilds from DB (correct after invalidation).");
    return;
  }
  const parsed = JSON.parse(raw);
  const data = parsed.data || [];
  const withCoords = data.filter((s: any) => s.latitude != null && s.longitude != null);
  console.log("cached dataset size:", data.length, "| entries with coords:", withCoords.length);
  for (const s of withCoords) {
    console.log(`  marker: ${s.name} (${s.latitude}, ${s.longitude}) city=${s.city}`);
  }
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
