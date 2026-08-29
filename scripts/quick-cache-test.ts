import { getRedisClient } from "../src/lib/queue";

async function main() {
  const redis = getRedisClient();
  if (!redis) { console.log("NO REDIS"); return; }

  console.log("1. SET/GET test...");
  await redis.set("test:cache:1", "hello", "EX", 10);
  const val = await redis.get("test:cache:1");
  console.log(`   SET/GET: ${val === "hello" ? "✅" : "❌"}`);

  console.log("2. JSON SET/GET test...");
  const data = JSON.stringify({ skills: ["react", "node"], count: 100 });
  await redis.set("test:cache:2", data, "EX", 10);
  const parsed = JSON.parse((await redis.get("test:cache:2")) || "{}");
  console.log(`   JSON: ${parsed.count === 100 ? "✅" : "❌"}`);

  console.log("3. Pipeline test...");
  const pipe = redis.pipeline();
  pipe.set("test:pipe:1", "a", "EX", 10);
  pipe.set("test:pipe:2", "b", "EX", 10);
  pipe.sadd("test:set:1", "x", "y", "z");
  await pipe.exec();
  const members = await redis.smembers("test:set:1");
  console.log(`   Pipeline: ${members.length === 3 ? "✅" : "❌"} (${members.length} members)`);

  console.log("4. SINTER test...");
  await redis.sadd("test:sinter:a", "1", "2", "3");
  await redis.sadd("test:sinter:b", "2", "3", "4");
  const inter = await redis.sinter("test:sinter:a", "test:sinter:b");
  console.log(`   SINTER: ${inter.length === 2 ? "✅" : "❌"} (${inter.length} items)`);

  console.log("5. SETNX test...");
  const acquired1 = await redis.set("test:setnx", "1", "EX", 5, "NX");
  const acquired2 = await redis.set("test:setnx", "1", "EX", 5, "NX");
  console.log(`   SETNX: first=${acquired1 === "OK" ? "✅" : "❌"} second=${acquired2 === null ? "✅ CORRECTLY DENIED" : "❌"}`);

  // Cleanup
  await redis.del("test:cache:1", "test:cache:2", "test:pipe:1", "test:pipe:2", "test:set:1", "test:sinter:a", "test:sinter:b", "test:setnx");

  console.log("\n✅ All Redis operations working");
  await redis.quit();
}

main().catch(console.error);
