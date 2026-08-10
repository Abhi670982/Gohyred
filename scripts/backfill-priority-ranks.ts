import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { PRIORITY_COMPANIES, companyAliasMatch } from "../src/lib/jobs/priorityCompanies";

async function backfill() {
  console.log("=================================================");
  console.log(" BACKFILLING PRIORITY RANKS FOR EXISTING JOBS");
  console.log("=================================================\n");

  const totalJobs = await prisma.job.count();
  console.log(`Total jobs in DB: ${totalJobs}`);

  let updatedCount = 0;

  for (const comp of PRIORITY_COMPANIES) {
    const aliasConditions = comp.aliases
      .map(companyAliasMatch)
      .filter((c): c is NonNullable<typeof c> => c !== null);

    const result = await prisma.job.updateMany({
      where: {
        OR: aliasConditions,
      },
      data: {
        priorityRank: comp.rank,
      },
    });

    if (result.count > 0) {
      updatedCount += result.count;
      console.log(`Updated #${comp.rank} ${comp.companyName.padEnd(25)} -> ${result.count} jobs set to priorityRank = ${comp.rank}`);
    }
  }

  // Set all remaining non-priority jobs to 999
  const nonPriorityResult = await prisma.job.updateMany({
    where: {
      priorityRank: { notIn: PRIORITY_COMPANIES.map(c => c.rank) },
    },
    data: {
      priorityRank: 999,
    },
  });

  console.log(`Non-priority jobs set to priorityRank = 999: ${nonPriorityResult.count}`);
  console.log(`\nBackfill complete! Total priority jobs updated: ${updatedCount}`);
}

backfill()
  .catch((err) => console.error("Backfill error:", err))
  .finally(async () => await prisma.$disconnect());
