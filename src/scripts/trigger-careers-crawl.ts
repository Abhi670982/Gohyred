import { triggerManualScheduledCrawl } from "../lib/scheduler";
import { runSourceSync } from "../lib/pipeline";
import { prisma } from "../lib/prisma";

async function main() {
  // ── CRAWLER_ENABLED feature flag ──
  const crawlerEnabled = (process.env.CRAWLER_ENABLED ?? "true").toLowerCase();
  if (crawlerEnabled === "false" || crawlerEnabled === "0") {
    console.log("============================================================");
    console.log("=== CRAWLER DISABLED (CRAWLER_ENABLED=false) ===");
    console.log("Company Careers acquisition will NOT be triggered.");
    console.log("Set CRAWLER_ENABLED=true to re-enable.");
    console.log("============================================================");
    process.exit(0);
  }

  console.log("============================================================");
  console.log("=== MANUAL CONTROLLED CAREERS ACQUISITION TRIGGER ===");
  console.log("============================================================");

  const mode = process.argv[2] || "direct"; // "direct" or "queue"

  if (mode === "queue") {
    const res = await triggerManualScheduledCrawl();
    console.log(`[Trigger] Enqueued background crawl into BullMQ:`, res);
  } else {
    console.log("[Trigger] Running controlled Company Careers acquisition directly via pipeline...");
    const res = await runSourceSync("careers", ["software engineer"]);
    console.log("[Trigger] Acquisition execution complete. Summary metrics:", res.metrics);
    if ((res.metrics.jobsInserted || 0) > 0) {
      try {
        console.log("[Trigger] New jobs inserted — syncing Startup Radar...");
        const { ingestStartupsFromJobs, refreshAllActiveJobCounts } = await import("../lib/startup-radar/startup-ingestion");
        await ingestStartupsFromJobs();
        await refreshAllActiveJobCounts();
        console.log("[Trigger] Startup Radar sync complete.");
      } catch (syncErr: any) {
        console.warn("[Trigger] Startup Radar sync warning:", syncErr.message);
      }
    }
  }

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("[Trigger Fatal Error]:", err);
  await prisma.$disconnect();
  process.exit(1);
});
