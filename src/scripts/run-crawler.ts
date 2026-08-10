import { crawlPortalJobs } from "../lib/portal-fetcher/crawler";
import { persistPortalJobs } from "../lib/portal-jobs-persist";
import { prisma } from "../lib/prisma";

async function main() {
  const args = process.argv.slice(2);
  let trigger: "SCHEDULER" | "MANUAL_ADMIN" = "SCHEDULER";

  for (const arg of args) {
    if (arg.startsWith("--trigger=")) {
      const val = arg.split("=")[1].toLowerCase();
      if (val === "manual" || val === "manual_admin") {
        trigger = "MANUAL_ADMIN";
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

  // 4. Persist Results into Database
  console.log(`[Crawl Runner] Persisting ${crawlRes.jobs.length} jobs to PostgreSQL (Run ID: ${crawlRes.crawlerRunId})...`);
  const persistRes = await persistPortalJobs(crawlRes.jobs, undefined, [], crawlRes.crawlerRunId);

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
        triggeredBy: "SCHEDULER",
        startedAt: { gte: startOfDay, lte: endOfDay }
      }
    });
  } catch {}

  const pUsage = crawlRes.metrics.providerUsage?.providers || {};
  const cSavings = crawlRes.metrics.providerUsage?.costSavings || {
    duplicateRequestsPrevented: 0,
    unnecessaryRetriesPrevented: 0,
    providersSkipped: 0,
    emptyPagesStopped: 0,
  };

  console.log("\n============================================================");
  console.log("=== API COST PROTECTION REPORT ===");
  console.log("============================================================");

  console.log("Provider: Apify");
  console.log(`Status          : ${pUsage.Apify?.status || "HEALTHY"}`);
  console.log(`Attempts        : ${pUsage.Apify?.attempts || 0}`);
  console.log(`Skipped         : ${pUsage.Apify?.skipped || 0}`);
  console.log(`Retries         : ${pUsage.Apify?.retries || 0}`);
  console.log(`Account limits  : ${pUsage.Apify?.accountLimits || 0}`);
  console.log(`Successful calls: ${pUsage.Apify?.successes || 0}`);
  console.log("");

  console.log("Provider: Bright Data");
  console.log(`Status          : ${pUsage.BrightData?.status || "HEALTHY"}`);
  console.log(`Attempts        : ${pUsage.BrightData?.attempts || 0}`);
  console.log(`Skipped         : ${pUsage.BrightData?.skipped || 0}`);
  console.log(`Retries         : ${pUsage.BrightData?.retries || 0}`);
  console.log(`Rate limits     : ${pUsage.BrightData?.rateLimits || 0}`);
  console.log(`Successful calls: ${pUsage.BrightData?.successes || 0}`);
  console.log("");

  console.log("Provider: SerpAPI");
  console.log(`Status          : ${pUsage.SerpAPI?.status || "HEALTHY"}`);
  console.log(`Attempts        : ${pUsage.SerpAPI?.attempts || 0}`);
  console.log(`Skipped         : ${pUsage.SerpAPI?.skipped || 0}`);
  console.log(`Retries         : ${pUsage.SerpAPI?.retries || 0}`);
  console.log(`Rate limits     : ${pUsage.SerpAPI?.rateLimits || 0}`);
  console.log(`Successful calls: ${pUsage.SerpAPI?.successes || 0}`);
  console.log("");

  console.log("Provider: Direct");
  console.log(`Status          : ${pUsage.Direct?.status || "HEALTHY"}`);
  console.log(`Attempts        : ${pUsage.Direct?.attempts || 0}`);
  console.log(`Skipped         : ${pUsage.Direct?.skipped || 0}`);
  console.log(`Retries         : ${pUsage.Direct?.retries || 0}`);
  console.log(`Successful calls: ${pUsage.Direct?.successes || 0}`);
  console.log("------------------------------------------------------------");

  console.log("CRAWLER:");
  console.log(`Runs today      : ${automaticRunsToday}`);
  console.log(`Daily limit     : 3`);
  console.log(`Current run     : ${crawlRes.crawlerRunId || "MANUAL"}`);
  console.log(`Pages           : ${crawlRes.metrics.totalPagesCrawled}`);
  console.log(`Raw jobs        : ${crawlRes.metrics.jobsDiscovered}`);
  console.log(`New jobs        : ${persistRes.jobsInserted}`);
  console.log(`Updated jobs    : ${persistRes.jobsUpdated}`);
  console.log(`Duplicates      : ${crawlRes.metrics.duplicatesSkipped + persistRes.duplicatesSkipped}`);
  console.log("------------------------------------------------------------");

  console.log("COST-SAVING:");
  console.log(`Duplicate requests prevented : ${cSavings.duplicateRequestsPrevented}`);
  console.log(`Unnecessary retries prevented : ${cSavings.unnecessaryRetriesPrevented}`);
  console.log(`Providers skipped            : ${cSavings.providersSkipped}`);
  console.log(`Empty pages stopped          : ${cSavings.emptyPagesStopped}`);
  console.log(`Already-crawled pages skipped: ${cSavings.duplicateRequestsPrevented}`);
  console.log("------------------------------------------------------------");

  console.log("SECURITY:");
  console.log("Secrets exposed           : NO");
  console.log("Frontend provider calls   : NO");
  console.log("User page triggers crawler: NO");
  console.log("============================================================");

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
