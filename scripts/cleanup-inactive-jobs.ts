import { prisma } from "../src/lib/prisma";

function normalize(str: string | null | undefined): string {
  if (!str) return "";
  return str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, "");
}

async function main() {
  console.log("=== STARTING SAFE INACTIVE JOB CLEANUP ===");

  // 1. Fetch all Startup names for protection lookup
  const startups = await prisma.startup.findMany({
    select: { name: true },
  });

  const startupNameSet = new Set<string>();
  const startupNormalizedSet = new Set<string>();

  for (const s of startups) {
    if (s.name) {
      startupNameSet.add(s.name.toLowerCase().trim());
      startupNormalizedSet.add(normalize(s.name));
    }
  }

  // 2. Fetch all inactive jobs and candidate selection
  console.log("Fetching inactive jobs candidate list...");
  const inactiveJobs = await prisma.job.findMany({
    where: { isActive: false },
    select: {
      id: true,
      company: true,
      normalizedCompany: true,
      _count: {
        select: {
          savedJobs: true,
          applications: true,
          activities: true,
          reports: true,
          userJobs: true,
        },
      },
    },
  });

  const safeIds: string[] = [];
  let protectedStartupCount = 0;
  let protectedFkCount = 0;

  for (const job of inactiveJobs) {
    const rawCompany = job.company ? job.company.toLowerCase().trim() : "";
    const normCompany = job.normalizedCompany ? job.normalizedCompany.toLowerCase().trim() : normalize(job.company);
    const compactNorm = normalize(job.company);

    const isStartupDep =
      startupNameSet.has(rawCompany) ||
      startupNameSet.has(normCompany) ||
      startupNormalizedSet.has(compactNorm);

    const hasFkDep =
      job._count.savedJobs > 0 ||
      job._count.applications > 0 ||
      job._count.activities > 0 ||
      job._count.reports > 0 ||
      job._count.userJobs > 0;

    if (isStartupDep) {
      protectedStartupCount++;
    } else if (hasFkDep) {
      protectedFkCount++;
    } else {
      safeIds.push(job.id);
    }
  }

  console.log(`Candidates for safe deletion: ${safeIds.length}`);
  console.log(`Protected (Startup Radar): ${protectedStartupCount}`);
  console.log(`Protected (FK relations): ${protectedFkCount}`);

  // 3. Batched Deletion
  const BATCH_SIZE = 500;
  let totalDeleted = 0;

  for (let i = 0; i < safeIds.length; i += BATCH_SIZE) {
    const batchIds = safeIds.slice(i, i + BATCH_SIZE);
    
    // Safety sanity check for batch: ensure no active job or FK in batch
    const deleteResult = await prisma.job.deleteMany({
      where: {
        id: { in: batchIds },
        isActive: false, // Extra defense-in-depth: never delete an active job
      },
    });

    totalDeleted += deleteResult.count;
    console.log(`Batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(safeIds.length / BATCH_SIZE)}: Deleted ${deleteResult.count} jobs. Total deleted so far: ${totalDeleted}`);
  }

  console.log(`\n=== CLEANUP FINISHED ===`);
  console.log(`Successfully deleted ${totalDeleted} safe inactive jobs.`);
}

main()
  .catch((err) => {
    console.error("Cleanup error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
