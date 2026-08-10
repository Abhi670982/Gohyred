import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { validateJobSourceIntegrity, isHomepageOrGenericUrl, isValidJobUrl, normalizeJobUrl } from "../src/lib/job-url-integrity";

async function runRepair() {
  console.log("=================================================");
  console.log("  DATABASE JOB SOURCE & URL INTEGRITY REPAIR     ");
  console.log("=================================================\n");

  const allJobs = await prisma.job.findMany({
    select: {
      id: true,
      title: true,
      company: true,
      source: true,
      sourceCategory: true,
      applyUrl: true,
      sourceUrl: true,
      dedupeHash: true,
      isActive: true,
    },
  });

  let homepageCleared = 0;
  let sourceCorrected = 0;
  let duplicatesDeactivated = 0;
  let totalProcessed = 0;

  const BATCH_SIZE = 30;
  let pendingUpdates: Array<{ id: string; data: any }> = [];

  const flush = async () => {
    if (pendingUpdates.length === 0) return;
    await prisma.$transaction(
      pendingUpdates.map((item) =>
        prisma.job.update({
          where: { id: item.id },
          data: item.data,
        })
      ),
      { timeout: 60000 }
    );
    pendingUpdates = [];
  };

  for (const job of allJobs) {
    totalProcessed++;
    const rawUrl = job.applyUrl || job.sourceUrl;
    const currentSource = job.source || "unknown";

    if (!rawUrl || isHomepageOrGenericUrl(rawUrl) || !isValidJobUrl(rawUrl)) {
      pendingUpdates.push({
        id: job.id,
        data: { applyUrl: null, sourceUrl: null, isActive: false },
      });
      homepageCleared++;
      if (pendingUpdates.length >= BATCH_SIZE) await flush();
      continue;
    }

    const cleanUrl = normalizeJobUrl(currentSource, rawUrl);
    const integrity = validateJobSourceIntegrity(currentSource, cleanUrl);

    if (integrity.isHomepage || integrity.isInvalidUrl) {
      pendingUpdates.push({
        id: job.id,
        data: { applyUrl: null, sourceUrl: null, isActive: false },
      });
      homepageCleared++;
      if (pendingUpdates.length >= BATCH_SIZE) await flush();
      continue;
    }

    if (!integrity.isValid && integrity.correctedSource !== currentSource) {
      const newSource = integrity.correctedSource;
      pendingUpdates.push({
        id: job.id,
        data: { source: newSource, applyUrl: cleanUrl, sourceUrl: cleanUrl },
      });
      sourceCorrected++;
    } else if (cleanUrl && cleanUrl !== rawUrl) {
      pendingUpdates.push({
        id: job.id,
        data: { applyUrl: cleanUrl, sourceUrl: cleanUrl },
      });
    }

    if (pendingUpdates.length >= BATCH_SIZE) await flush();
  }

  await flush();

  console.log("--- REPAIR SUMMARY ---");
  console.log(`  - Total Records Processed: ${totalProcessed}`);
  console.log(`  - Homepage/Invalid URLs Cleared & Deactivated: ${homepageCleared}`);
  console.log(`  - Source Misclassifications Corrected: ${sourceCorrected}`);
  console.log(`  - Duplicate Records Deactivated: ${duplicatesDeactivated}`);

  console.log("\n=================================================");
  console.log("  REPAIR COMPLETED SUCCESSFULLY                  ");
  console.log("=================================================");
}

runRepair()
  .catch((err) => {
    console.error("Repair error:", err);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
