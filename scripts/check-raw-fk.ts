import { prisma } from "../src/lib/prisma";

async function main() {
  // Direct raw query to check foreign key integrity in DB
  const invalidSavedJobs: any[] = await prisma.$queryRaw`
    SELECT sj.id, sj."jobId" FROM saved_jobs sj
    LEFT JOIN jobs j ON sj."jobId" = j.id
    WHERE j.id IS NULL
  `;

  const invalidApplications: any[] = await prisma.$queryRaw`
    SELECT a.id, a."jobId" FROM applications a
    LEFT JOIN jobs j ON a."jobId" = j.id
    WHERE j.id IS NULL
  `;

  const invalidActivities: any[] = await prisma.$queryRaw`
    SELECT act.id, act."jobId" FROM activities act
    LEFT JOIN jobs j ON act."jobId" = j.id
    WHERE act."jobId" IS NOT NULL AND j.id IS NULL
  `;

  const invalidReports: any[] = await prisma.$queryRaw`
    SELECT r.id, r."jobId" FROM reports r
    LEFT JOIN jobs j ON r."jobId" = j.id
    WHERE r."jobId" IS NOT NULL AND j.id IS NULL
  `;

  const invalidUserJobs: any[] = await prisma.$queryRaw`
    SELECT uj.id, uj."jobId" FROM user_jobs uj
    LEFT JOIN jobs j ON uj."jobId" = j.id
    WHERE j.id IS NULL
  `;

  console.log("=== RAW SQL FOREIGN KEY INTEGRITY AUDIT ===");
  console.log(`Orphan saved_jobs: ${invalidSavedJobs.length}`);
  console.log(`Orphan applications: ${invalidApplications.length}`);
  console.log(`Orphan activities: ${invalidActivities.length}`);
  console.log(`Orphan reports: ${invalidReports.length}`);
  console.log(`Orphan user_jobs: ${invalidUserJobs.length}`);

  await prisma.$disconnect();
}

main().catch(console.error);
