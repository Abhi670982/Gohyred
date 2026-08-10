import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { getTodayDateBounds } from "../src/lib/portal-fetcher/crawler";
import { checkApifyAccountQuota } from "../src/lib/apify-config";

async function runDiagnostic() {
  console.log("=================================================");
  console.log(" CRAWLER & MONITORING RECONCILIATION DIAGNOSTIC  ");
  console.log("=================================================\n");

  const { startOfDay, endOfDay } = getTodayDateBounds();

  // 1. Database Overview Metrics
  const totalJobs = await prisma.job.count();
  const activeJobs = await prisma.job.count({ where: { isActive: true } });
  const inactiveJobs = await prisma.job.count({ where: { isActive: false } });
  const createdToday = await prisma.job.count({ where: { createdAt: { gte: startOfDay, lte: endOfDay } } });
  const updatedToday = await prisma.job.count({
    where: { updatedAt: { gte: startOfDay, lte: endOfDay }, createdAt: { lt: startOfDay } },
  });
  const deactivatedToday = await prisma.job.count({
    where: { isActive: false, updatedAt: { gte: startOfDay, lte: endOfDay } },
  });
  const failedJobsCount = await prisma.failedJob.count();

  console.log("1. DATABASE OVERVIEW:");
  console.log(`   - Total Jobs in DB: ${totalJobs}`);
  console.log(`   - Active Jobs: ${activeJobs}`);
  console.log(`   - Inactive Jobs: ${inactiveJobs}`);
  console.log(`   - Total Check (Active + Inactive): ${activeJobs + inactiveJobs} (Matches Total: ${activeJobs + inactiveJobs === totalJobs})`);
  console.log(`   - Created Today: ${createdToday}`);
  console.log(`   - Updated Today: ${updatedToday}`);
  console.log(`   - Deactivated Today: ${deactivatedToday}`);
  console.log(`   - Failed Job Records: ${failedJobsCount}`);

  // 2. Source Breakdown in DB
  const sources = ["linkedin", "indeed", "wellfound", "internshala", "naukri", "foundit", "careers", "aggregator"];
  console.log("\n2. JOBS BY SOURCE IN DB:");
  for (const src of sources) {
    const total = await prisma.job.count({ where: { source: { equals: src, mode: "insensitive" } } });
    const active = await prisma.job.count({ where: { source: { equals: src, mode: "insensitive" }, isActive: true } });
    const inactive = await prisma.job.count({ where: { source: { equals: src, mode: "insensitive" }, isActive: false } });
    console.log(`   - ${src.padEnd(12)}: Total=${total.toString().padStart(5)}, Active=${active.toString().padStart(5)}, Inactive=${inactive.toString().padStart(5)}`);
  }

  // 3. Crawler Runs Analysis
  const totalRunsToday = await prisma.crawlerRun.count({ where: { startedAt: { gte: startOfDay, lte: endOfDay } } });
  const autoRunsToday = await prisma.crawlerRun.count({ where: { triggeredBy: "SCHEDULER", startedAt: { gte: startOfDay, lte: endOfDay } } });
  const manualRunsToday = await prisma.crawlerRun.count({ where: { triggeredBy: "MANUAL_ADMIN", startedAt: { gte: startOfDay, lte: endOfDay } } });

  console.log("\n3. CRAWLER RUNS TODAY:");
  console.log(`   - Automatic Runs Today (SCHEDULER): ${autoRunsToday} / 3`);
  console.log(`   - Manual Runs Today (MANUAL_ADMIN): ${manualRunsToday}`);
  console.log(`   - Total Runs Today: ${totalRunsToday}`);

  const latestRun = await prisma.crawlerRun.findFirst({
    orderBy: { startedAt: "desc" },
    include: { sourceRuns: true },
  });

  if (latestRun) {
    console.log("\n4. LATEST CRAWLER RUN RECORD:");
    console.log(`   - Run ID: ${latestRun.id}`);
    console.log(`   - Triggered By: ${latestRun.triggeredBy}`);
    console.log(`   - Status: ${latestRun.status}`);
    console.log(`   - Started At: ${latestRun.startedAt.toISOString()}`);
    console.log(`   - Finished At: ${latestRun.finishedAt ? latestRun.finishedAt.toISOString() : "N/A"}`);
    console.log(`   - Duration: ${latestRun.durationMs ? `${(latestRun.durationMs / 1000).toFixed(1)}s` : "N/A"}`);
    console.log(`   - Jobs Fetched: ${latestRun.jobsFetched}`);
    console.log(`   - New Jobs: ${latestRun.newJobs}`);
    console.log(`   - Updated Jobs: ${latestRun.updatedJobs}`);
    console.log(`   - Duplicates Skipped: ${latestRun.duplicateJobs}`);
    console.log(`   - Sources Passed: ${latestRun.successfulSources} / ${latestRun.totalSources}`);
    console.log(`   - Sources Failed: ${latestRun.failedSources}`);

    console.log("\n   LATEST RUN SOURCE DETAILS:");
    for (const sr of latestRun.sourceRuns) {
      console.log(`     * ${sr.source.padEnd(12)} | Status: ${sr.status.padEnd(10)} | Provider: ${(sr.provider || "Direct").padEnd(12)} | Raw: ${sr.rawJobs} | Valid: ${sr.validJobs} | Error: ${sr.errorMessage || "None"}`);
    }
  }

  // 4. Provider Preflight Checks
  console.log("\n5. PROVIDER API & PREFLIGHT DIAGNOSTICS:");
  const apifyToken = process.env.APIFY_TOKEN || process.env.APIFY_API_TOKEN || "";
  if (apifyToken) {
    const preflight = await checkApifyAccountQuota(apifyToken);
    console.log(`   - Apify Quota Preflight: Valid=${preflight.valid}, ErrorCategory=${preflight.errorCategory || "None"}, Error=${preflight.error || "None"}`);
  } else {
    console.log("   - Apify Token: Missing");
  }

  const serpApiKey = process.env.SERPAPI_KEY || process.env.SERPAPI_API_KEY || "";
  console.log(`   - SerpAPI Key Present: ${Boolean(serpApiKey)} (Length: ${serpApiKey.length})`);
  console.log(`   - BrightData Key Present: ${Boolean(process.env.BRIGHTDATA_API_KEY)}`);

  console.log("\n=================================================");
  console.log(" DIAGNOSTIC COMPLETE                             ");
  console.log("=================================================");
}

runDiagnostic()
  .catch((err) => {
    console.error("Diagnostic error:", err);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
