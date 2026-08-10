import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { validateJobSourceIntegrity, isHomepageOrGenericUrl, isValidJobUrl } from "../src/lib/job-url-integrity";

async function runFastRepair() {
  console.log("=================================================");
  console.log("  FAST DATABASE JOB SOURCE & URL INTEGRITY REPAIR");
  console.log("=================================================\n");

  // 1. Bulk deactivate exact known homepage URLs in one SQL query!
  const homepageDomains = [
    "https://linkedin.com",
    "https://www.linkedin.com",
    "https://www.linkedin.com/",
    "https://www.linkedin.com/jobs",
    "https://www.linkedin.com/jobs/",
    "https://wellfound.com",
    "https://www.wellfound.com",
    "https://wellfound.com/",
    "https://wellfound.com/jobs",
    "https://wellfound.com/jobs/",
    "https://indeed.com",
    "https://www.indeed.com",
    "https://in.indeed.com",
    "https://in.indeed.com/",
    "https://www.indeed.com/jobs",
    "https://internshala.com",
    "https://www.internshala.com",
    "https://internshala.com/",
    "https://internshala.com/jobs",
    "https://internshala.com/internships",
    "https://naukri.com",
    "https://www.naukri.com",
    "https://www.naukri.com/",
    "https://foundit.in",
    "https://www.foundit.in",
    "https://www.foundit.in/",
  ];

  const bulkCleared = await prisma.job.updateMany({
    where: {
      OR: [
        { applyUrl: { in: homepageDomains } },
        { sourceUrl: { in: homepageDomains } },
      ],
    },
    data: {
      applyUrl: null,
      sourceUrl: null,
      isActive: false,
    },
  });

  console.log(`⚡ Bulk cleared & deactivated ${bulkCleared.count} exact homepage records in DB.`);

  // 2. Fetch remaining active jobs that have an applyUrl or sourceUrl
  const remainingJobs = await prisma.job.findMany({
    where: {
      isActive: true,
      OR: [
        { applyUrl: { not: null } },
        { sourceUrl: { not: null } },
      ],
    },
    select: {
      id: true,
      source: true,
      applyUrl: true,
      sourceUrl: true,
      company: true,
      title: true,
    },
  });

  console.log(`🔍 Checking remaining ${remainingJobs.length} active jobs with URLs for integrity...`);

  let homepageClearedCount = 0;
  let sourceCorrectedCount = 0;

  for (const job of remainingJobs) {
    const rawUrl = job.applyUrl || job.sourceUrl;
    const currentSource = job.source || "unknown";

    if (!rawUrl || isHomepageOrGenericUrl(rawUrl) || !isValidJobUrl(rawUrl)) {
      await prisma.job.update({
        where: { id: job.id },
        data: { applyUrl: null, sourceUrl: null, isActive: false },
      });
      homepageClearedCount++;
      continue;
    }

    const integrity = validateJobSourceIntegrity(currentSource, rawUrl);
    if (integrity.isHomepage || integrity.isInvalidUrl) {
      await prisma.job.update({
        where: { id: job.id },
        data: { applyUrl: null, sourceUrl: null, isActive: false },
      });
      homepageClearedCount++;
    } else if (!integrity.isValid && integrity.correctedSource !== currentSource) {
      await prisma.job.update({
        where: { id: job.id },
        data: { source: integrity.correctedSource },
      });
      sourceCorrectedCount++;
    }
  }

  console.log("\n--- REPAIR SUMMARY ---");
  console.log(`  - Bulk Homepage Records Cleared: ${bulkCleared.count}`);
  console.log(`  - Additional Homepage/Invalid Records Deactivated: ${homepageClearedCount}`);
  console.log(`  - Source Misclassifications Corrected: ${sourceCorrectedCount}`);
  console.log("\n=================================================");
  console.log("  FAST REPAIR COMPLETED SUCCESSFULLY             ");
  console.log("=================================================");
}

runFastRepair()
  .catch((err) => {
    console.error("Fast Repair error:", err);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
