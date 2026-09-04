import { prisma } from "../src/lib/prisma";

async function main() {
  console.log("=== RUNNING POST-DELETE INTEGRITY CHECKS ===");

  // 1. Startup Radar Check
  const startupsCount = await prisma.startup.count();
  console.log(`✓ Startup Radar startups count: ${startupsCount}`);

  // Check if any activeJobCount changed or became invalid
  const startupsWithJobs = await prisma.startup.findMany({
    where: { activeJobCount: { gt: 0 } },
    select: { id: true, name: true, activeJobCount: true },
    take: 5,
  });
  console.log("✓ Sample Startups with activeJobCount > 0:", JSON.stringify(startupsWithJobs, null, 2));

  // 2. Jobs Table Check
  const activeCount = await prisma.job.count({ where: { isActive: true } });
  const inactiveCount = await prisma.job.count({ where: { isActive: false } });
  const totalCount = await prisma.job.count();

  console.log(`✓ Total Jobs count: ${totalCount}`);
  console.log(`✓ Active Jobs count: ${activeCount}`);
  console.log(`✓ Remaining Inactive Jobs count: ${inactiveCount}`);

  // 3. Raw Foreign Key Integrity Checks across all dependent tables
  const orphanSaved: any[] = await prisma.$queryRaw`
    SELECT sj.id FROM saved_jobs sj LEFT JOIN jobs j ON sj."jobId" = j.id WHERE j.id IS NULL
  `;
  const orphanApps: any[] = await prisma.$queryRaw`
    SELECT a.id FROM applications a LEFT JOIN jobs j ON a."jobId" = j.id WHERE j.id IS NULL
  `;
  const orphanActs: any[] = await prisma.$queryRaw`
    SELECT act.id FROM activities act LEFT JOIN jobs j ON act."jobId" = j.id WHERE act."jobId" IS NOT NULL AND j.id IS NULL
  `;
  const orphanReps: any[] = await prisma.$queryRaw`
    SELECT r.id FROM reports r LEFT JOIN jobs j ON r."jobId" = j.id WHERE r."jobId" IS NOT NULL AND j.id IS NULL
  `;
  const orphanUserJobs: any[] = await prisma.$queryRaw`
    SELECT uj.id FROM user_jobs uj LEFT JOIN jobs j ON uj."jobId" = j.id WHERE j.id IS NULL
  `;

  console.log(`✓ Orphan SavedJobs: ${orphanSaved.length}`);
  console.log(`✓ Orphan Applications: ${orphanApps.length}`);
  console.log(`✓ Orphan Activities: ${orphanActs.length}`);
  console.log(`✓ Orphan Reports: ${orphanReps.length}`);
  console.log(`✓ Orphan UserJobs: ${orphanUserJobs.length}`);

  if (orphanSaved.length + orphanApps.length + orphanActs.length + orphanReps.length + orphanUserJobs.length === 0) {
    console.log("✓ ZERO ORPHANS OR BROKEN REFERENCES FOUND!");
  } else {
    console.error("ERROR: Broken references detected!");
    process.exit(1);
  }

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("Integrity check error:", err);
  process.exit(1);
});
