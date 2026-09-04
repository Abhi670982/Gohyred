import { prisma } from "../src/lib/prisma";

function normalize(str: string | null | undefined): string {
  if (!str) return "";
  return str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, "");
}

async function main() {
  console.log("=== FORENSIC DB AUDIT STARTED ===");

  // 1. Basic Job counts
  const totalJobs = await prisma.job.count();
  const activeJobs = await prisma.job.count({ where: { isActive: true } });
  const inactiveJobs = await prisma.job.count({ where: { isActive: false } });

  console.log(`Total Jobs: ${totalJobs}`);
  console.log(`Active Jobs: ${activeJobs}`);
  console.log(`Inactive Jobs: ${inactiveJobs}`);

  // 2. Fetch all Startups for Startup Radar matching
  const startups = await prisma.startup.findMany({
    select: { id: true, name: true, slug: true, activeJobCount: true },
  });

  console.log(`Total Startups in Startup Radar: ${startups.length}`);

  const startupNameSet = new Set<string>();
  const startupNormalizedSet = new Set<string>();

  for (const s of startups) {
    if (s.name) {
      startupNameSet.add(s.name.toLowerCase().trim());
      startupNormalizedSet.add(normalize(s.name));
    }
  }

  // 3. Fetch all inactive jobs and check dependencies
  const inactiveJobsList = await prisma.job.findMany({
    where: { isActive: false },
    select: {
      id: true,
      title: true,
      company: true,
      normalizedCompany: true,
      postedAt: true,
      source: true,
      createdAt: true,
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

  const connectedToStartupRadar: typeof inactiveJobsList = [];
  const protectedOtherFk: typeof inactiveJobsList = [];
  const safeToDelete: typeof inactiveJobsList = [];

  for (const job of inactiveJobsList) {
    const rawCompany = job.company ? job.company.toLowerCase().trim() : "";
    const normCompany = job.normalizedCompany ? job.normalizedCompany.toLowerCase().trim() : normalize(job.company);
    const compactNorm = normalize(job.company);

    const isStartupRadarDep =
      startupNameSet.has(rawCompany) ||
      startupNameSet.has(normCompany) ||
      startupNormalizedSet.has(compactNorm);

    const hasFkDep =
      job._count.savedJobs > 0 ||
      job._count.applications > 0 ||
      job._count.activities > 0 ||
      job._count.reports > 0 ||
      job._count.userJobs > 0;

    if (isStartupRadarDep) {
      connectedToStartupRadar.push(job);
    } else if (hasFkDep) {
      protectedOtherFk.push(job);
    } else {
      safeToDelete.push(job);
    }
  }

  console.log("\n=== INACTIVE JOB CLASSIFICATION RESULTS ===");
  console.log(`Inactive jobs connected to Startup Radar: ${connectedToStartupRadar.length}`);
  console.log(`Inactive jobs protected by other FK relations (Saved, App, Activity, Report, UserJob): ${protectedOtherFk.length}`);
  console.log(`Inactive jobs SAFE TO DELETE: ${safeToDelete.length}`);
  console.log(`Total Protected Inactive Jobs: ${connectedToStartupRadar.length + protectedOtherFk.length}`);

  // Sample records
  const sampleActive = await prisma.job.findMany({
    where: { isActive: true },
    take: 3,
    select: { id: true, title: true, company: true, isActive: true },
  });

  console.log("\n--- Sample Active Jobs (3) ---");
  console.log(JSON.stringify(sampleActive, null, 2));

  console.log("\n--- Sample Inactive Jobs Connected to Startup Radar (up to 3) ---");
  console.log(JSON.stringify(connectedToStartupRadar.slice(0, 3).map(j => ({ id: j.id, title: j.title, company: j.company })), null, 2));

  console.log("\n--- Sample Inactive Jobs Protected by FK (up to 3) ---");
  console.log(JSON.stringify(protectedOtherFk.slice(0, 3).map(j => ({ id: j.id, title: j.title, company: j.company, counts: j._count })), null, 2));

  console.log("\n--- Sample Inactive Jobs SAFE TO DELETE (up to 3) ---");
  console.log(JSON.stringify(safeToDelete.slice(0, 3).map(j => ({ id: j.id, title: j.title, company: j.company, source: j.source })), null, 2));

  // Check Foreign Key constraints in Prisma Schema to be 100% sure
  console.log("\n=== FOREIGN KEY SAFETY VERIFICATION ===");
  console.log("Checking if any job in safeToDelete has any remaining FK reference...");

  const safeIds = safeToDelete.map((j) => j.id);
  let fkCheckErrors = 0;

  if (safeIds.length > 0) {
    const savedJobCount = await prisma.savedJob.count({ where: { jobId: { in: safeIds } } });
    const appCount = await prisma.application.count({ where: { jobId: { in: safeIds } } });
    const actCount = await prisma.activity.count({ where: { jobId: { in: safeIds } } });
    const repCount = await prisma.report.count({ where: { jobId: { in: safeIds } } });
    const userJobCount = await prisma.userJob.count({ where: { jobId: { in: safeIds } } });

    console.log(`FK count in saved_jobs for safeToDelete: ${savedJobCount}`);
    console.log(`FK count in applications for safeToDelete: ${appCount}`);
    console.log(`FK count in activities for safeToDelete: ${actCount}`);
    console.log(`FK count in reports for safeToDelete: ${repCount}`);
    console.log(`FK count in user_jobs for safeToDelete: ${userJobCount}`);

    if (savedJobCount + appCount + actCount + repCount + userJobCount > 0) {
      console.error("ERROR: safeToDelete candidate has foreign key references!");
      fkCheckErrors++;
    } else {
      console.log("✓ Zero foreign-key violations found in safeToDelete candidates!");
    }
  }

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error("Error during audit:", e);
  prisma.$disconnect();
  process.exit(1);
});
