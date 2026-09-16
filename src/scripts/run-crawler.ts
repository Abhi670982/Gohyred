import { crawlPortalJobs } from "../lib/portal-fetcher/crawler";
import { prisma } from "../lib/prisma";

async function main() {
  // ── CRAWLER_ENABLED feature flag ──
  // Set CRAWLER_ENABLED=false to disable ALL automatic crawler execution.
  // Manual/admin triggers are also blocked while this flag is false.
  const crawlerEnabled = (process.env.CRAWLER_ENABLED ?? "true").toLowerCase();
  if (crawlerEnabled === "false" || crawlerEnabled === "0") {
    console.log("============================================================");
    console.log("=== CRAWLER DISABLED (CRAWLER_ENABLED=false) ===");
    console.log("No crawler execution will be performed.");
    console.log("Set CRAWLER_ENABLED=true to re-enable.");
    console.log("============================================================");
    process.exit(0);
  }

  const args = process.argv.slice(2);
  let trigger = "GH_ACTIONS_SCHEDULED";

  for (const arg of args) {
    if (arg.startsWith("--trigger=")) {
      const val = arg.split("=")[1].toLowerCase();
      if (val === "manual" || val === "manual_admin") {
        trigger = "GH_ACTIONS_MANUAL";
      } else if (val === "scheduled") {
        trigger = "GH_ACTIONS_SCHEDULED";
      }
    }
  }

  console.log("============================================================");
  console.log("=== GOHYRED CRAWLER EXECUTION RUNNER ===");
  console.log(`=== Trigger Mode: ${trigger} ===`);
  console.log("============================================================");

  // 1. Verify Database Connection
  try {
    await prisma.$connect();
    console.log("[Preflight DB Check] Connected to PostgreSQL successfully.");
  } catch (dbErr: any) {
    console.error("[Preflight DB Error] Failed to connect to PostgreSQL:", dbErr.message || dbErr);
    process.exit(1);
  }

  // 2. Preflight API Service Check (Only log Configured or Missing, never log secret values)
  const hasApify = Boolean(process.env.APIFY_TOKEN || process.env.APIFY_API_TOKEN);
  const hasSerpApi = Boolean(process.env.SERPAPI_KEY || process.env.SERPAPI_API_KEY);
  const hasBrightData = Boolean(process.env.BRIGHTDATA_API_KEY || process.env.BRIGHTDATA_KEY);

  console.log(`[Preflight Services] Apify: ${hasApify ? "Configured" : "Missing"}`);
  console.log(`[Preflight Services] SerpAPI: ${hasSerpApi ? "Configured" : "Missing"}`);
  console.log(`[Preflight Services] BrightData: ${hasBrightData ? "Configured" : "Missing"}`);

  // 3. Execute Multi-Portal Crawl
  console.log(`[Crawl Runner] Executing multi-portal job crawl (Trigger: ${trigger})...`);
  const crawlRes = await crawlPortalJobs({
    portal: "all",
    location: "India",
    maxPages: 3,
    triggeredBy: trigger,
  });

  if (crawlRes.metrics.status === "DAILY_LIMIT_REACHED") {
    console.log("============================================================");
    console.log("=== CRAWLER SKIPPED: DAILY LIMIT REACHED ===");
    console.log("The maximum of 3 automatic crawler cycles for today has already been completed.");
    console.log("No external API requests were made.");
    console.log("============================================================");
    await prisma.$disconnect();
    process.exit(0);
  }

  // 4. Results are persisted incrementally per source inside crawlPortalJobs
  //    (identity-aware, skip-known, checkpointed). Report the real metrics.
  console.log(`[Crawl Runner] Crawl complete (Run ID: ${crawlRes.crawlerRunId}). ${crawlRes.jobs.length} unique jobs processed across sources.`);

  // 5. Query Today's Automatic Crawl Pass Count for Reporting
  let automaticRunsToday = 0;
  try {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
    const dateStr = formatter.format(now);
    const startOfDay = new Date(`${dateStr}T00:00:00.000+05:30`);
    const endOfDay = new Date(`${dateStr}T23:59:59.999+05:30`);

    automaticRunsToday = await prisma.crawlerRun.count({
      where: {
        triggeredBy: "GH_ACTIONS_SCHEDULED",
        startedAt: { gte: startOfDay, lte: endOfDay }
      }
    });
  } catch {}

  console.log("============================================================");
  console.log("=== GOHYRED CRAWLER EXECUTION SUMMARY ===");
  console.log("============================================================");
  console.log(`Crawler Run ID   : ${crawlRes.crawlerRunId || "N/A"}`);
  console.log(`Trigger Mode     : ${trigger}`);
  console.log(`Automatic Runs Today: ${automaticRunsToday} / 3`);
  console.log(`Overall Status   : ${crawlRes.metrics.status}`);
  console.log(`Duration         : ${(crawlRes.metrics.durationMs / 1000).toFixed(1)}s`);
  console.log("------------------------------------------------------------");
  console.log(`Pages Crawled    : ${crawlRes.metrics.totalPagesCrawled}`);
  console.log(`Provider Requests: ${crawlRes.metrics.providerRequests || 0}`);
  console.log(`Jobs Discovered  : ${crawlRes.metrics.jobsDiscovered}`);
  console.log(`New Jobs         : ${crawlRes.metrics.jobsInserted || 0}`);
  console.log(`Updated Jobs     : ${crawlRes.metrics.jobsUpdated || 0}`);
  console.log(`Known Skipped    : ${crawlRes.metrics.jobsSkippedKnown || 0}`);
  console.log(`Duplicates       : ${crawlRes.metrics.duplicatesSkipped || 0}`);
  console.log(`Closed Jobs      : ${crawlRes.metrics.jobsClosed || 0}`);
  console.log(`Successful Sources: ${crawlRes.metrics.successfulSources}`);
  console.log(`Failed Sources   : ${crawlRes.metrics.failedSources}`);
  console.log("============================================================");

  // Automatically sync newly crawled Delhi NCR startups to Startup Radar
  if ((crawlRes.metrics.jobsInserted || 0) > 0 || (crawlRes.metrics.jobsUpdated || 0) > 0) {
    try {
      console.log("[Crawl Runner] New/updated jobs detected — triggering automatic Startup Radar sync...");
      const { ingestStartupsFromJobs, refreshAllActiveJobCounts } = await import("../lib/startup-radar/startup-ingestion");
      const ingestRes = await ingestStartupsFromJobs();
      await refreshAllActiveJobCounts();
      console.log(`[Crawl Runner] Startup Radar sync complete: ${ingestRes.created} new startups created.`);
    } catch (ingestErr: any) {
      console.warn("[Crawl Runner] Startup Radar auto-sync warning:", ingestErr.message);
    }
  }

  if (crawlRes.metrics.status === "FAILED") {
    console.error("[Crawl Runner Failure] All crawler sources failed.");
    await prisma.$disconnect();
    process.exit(1);
  }

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("[Crawler Runner Fatal Error]:", err);
  await prisma.$disconnect();
  process.exit(1);
});
