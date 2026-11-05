import { triggerManualScheduledCrawl } from '@/lib/scheduler';
import { runCompanyCareersCrawler } from '@/lib/company-crawler/service';
import { COMPANY_CAREER_TRIGGER_GH_ACTIONS } from '@/lib/company-crawler/constants';
import { prisma } from '@/lib/prisma';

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

  const rawArg = process.argv[2] || "direct"; // "direct", "queue", "dry-run", "diagnostic"
  const isDryRun =
    process.argv.includes("--dry-run") ||
    rawArg === "dry-run" ||
    rawArg === "diagnostic" ||
    rawArg === "--dry-run";
  const maxBoardsArg = process.argv.find((a) => a.startsWith("--max-boards="));
  const maxBoards = maxBoardsArg
    ? parseInt(maxBoardsArg.split("=")[1], 10)
    : (isDryRun ? 5 : undefined);

  if (isDryRun) {
    console.log("=== EXECUTION MODE: DRY-RUN / DIAGNOSTIC (NO DATABASE WRITES) ===");
    console.log(`Diagnostic limit: max ${maxBoards ?? "all"} boards will be crawled.\n`);
  }

  if (rawArg === "queue") {
    const res = await triggerManualScheduledCrawl();
    console.log(`[Trigger] Enqueued background crawl into BullMQ:`, res);
  } else {
    console.log(
      `[Trigger] Running controlled Company Careers acquisition via shared crawler service (${isDryRun ? "DRY-RUN" : "PRODUCTION"})...`
    );
    // Unifies GH Actions cron with the 8h scheduler & admin button: same
    // service → same distributed lock → same CrawlerRun telemetry.
    const res = await runCompanyCareersCrawler({
      keyword: "software engineer",
      triggeredBy: isDryRun ? "MANUAL_DIAGNOSTIC_DRY_RUN" : COMPANY_CAREER_TRIGGER_GH_ACTIONS,
      dryRun: isDryRun,
      maxBoards,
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
  }

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("[Trigger Fatal Error]:", err);
  await prisma.$disconnect();
  process.exit(1);
});
