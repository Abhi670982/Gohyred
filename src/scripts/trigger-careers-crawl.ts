import { triggerManualScheduledCrawl } from "../lib/scheduler";
import { runCompanyCareersCrawler } from "../lib/company-crawler/service";
import { COMPANY_CAREER_TRIGGER_GH_ACTIONS } from "../lib/company-crawler/constants";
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
    console.log("[Trigger] Running controlled Company Careers acquisition via shared crawler service...");
    // Unifies GH Actions cron with the 8h scheduler & admin button: same
    // service → same distributed lock → same CrawlerRun telemetry.
    const res = await runCompanyCareersCrawler({
      keyword: "software engineer",
      triggeredBy: COMPANY_CAREER_TRIGGER_GH_ACTIONS,
    });
    console.log("[Trigger] Acquisition execution complete. Run:", {
      runId: res.runId,
      status: res.status,
      jobsFetched: res.jobsFetched,
      newJobs: res.newJobs,
      updatedJobs: res.updatedJobs,
      companySuccess: res.companySuccess,
      companyEmpty: res.companyEmpty,
      companyFailed: res.companyFailed,
    });
    if (res.newJobs > 0) {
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
