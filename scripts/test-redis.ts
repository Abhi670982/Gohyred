import IORedis from "ioredis";

const REDIS_URL = process.env.REDIS_URL;
if (!REDIS_URL) {
  console.log("NO REDIS_URL configured");
  process.exit(0);
}

console.log("Connecting to Redis...");
const redis = new IORedis(REDIS_URL, {
  maxRetriesPerRequest: 1,
  connectTimeout: 5000,
  tls: REDIS_URL.startsWith("rediss://") ? {} : undefined,
});

redis.on("connect", async () => {
  console.log("✅ Redis connected");
  try {
    const pong = await redis.ping();
    console.log(`✅ Ping: ${pong}`);
    const v = await redis.get("match:version");
    console.log(`✅ match:version = ${v || "0"}`);
    await redis.quit();
    process.exit(0);
  } catch (e: any) {
    console.log("❌ Command error:", e.message);
    process.exit(1);
  }
});

redis.on("error", (e) => {
  console.log("❌ Redis error:", e.message);
  process.exit(1);
});

setTimeout(() => {
  console.log("⏰ Connection timeout");
  process.exit(1);
}, 8000);
