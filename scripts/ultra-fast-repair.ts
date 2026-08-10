import "dotenv/config";
import { prisma } from "../src/lib/prisma";

async function runUltraFastRepair() {
  console.log("=================================================");
  console.log("  ULTRA FAST DB JOB SOURCE & URL REPAIR          ");
  console.log("=================================================\n");

  const homepageExact = [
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

  // 1. Bulk clear homepage URLs
  const r1 = await prisma.job.updateMany({
    where: {
      OR: [
        { applyUrl: { in: homepageExact } },
        { sourceUrl: { in: homepageExact } },
      ],
    },
    data: {
      applyUrl: null,
      sourceUrl: null,
      isActive: false,
    },
  });
  console.log(`  1. Bulk deactivated ${r1.count} exact homepage records.`);

  // 2. Bulk clear generic search landing URLs
  const r2 = await prisma.job.updateMany({
    where: {
      OR: [
        { applyUrl: { contains: "linkedin.com/jobs/search" } },
        { applyUrl: { contains: "seeker/job-search" } },
        { applyUrl: { equals: "javascript:void(0)" } },
      ],
    },
    data: {
      applyUrl: null,
      sourceUrl: null,
      isActive: false,
    },
  });
  console.log(`  2. Bulk deactivated ${r2.count} generic search landing records.`);

  // 3. Fix source misclassifications: Careers jobs with portal URLs -> correct source
  const portals = [
    { name: "linkedin", domain: "linkedin.com" },
    { name: "wellfound", domain: "wellfound.com" },
    { name: "indeed", domain: "indeed.com" },
    { name: "internshala", domain: "internshala.com" },
    { name: "naukri", domain: "naukri.com" },
    { name: "foundit", domain: "foundit.in" },
  ];

  let reclassified = 0;
  for (const portal of portals) {
    const r3 = await prisma.job.updateMany({
      where: {
        source: "careers",
        OR: [
          { applyUrl: { contains: portal.domain } },
          { sourceUrl: { contains: portal.domain } },
        ],
      },
      data: {
        source: portal.name,
      },
    });
    reclassified += r3.count;
  }
  console.log(`  3. Reclassified ${reclassified} portal jobs misclassified under 'careers'.`);

  // 4. Verify post-repair diagnostic stats
  const remainingHomepages = await prisma.job.count({
    where: {
      isActive: true,
      OR: [
        { applyUrl: { in: homepageExact } },
        { sourceUrl: { in: homepageExact } },
      ],
    },
  });

  const remainingCareersPortal = await prisma.job.count({
    where: {
      source: "careers",
      OR: [
        { applyUrl: { contains: "linkedin.com" } },
        { applyUrl: { contains: "wellfound.com" } },
        { applyUrl: { contains: "indeed.com" } },
        { applyUrl: { contains: "internshala.com" } },
        { applyUrl: { contains: "naukri.com" } },
        { applyUrl: { contains: "foundit.in" } },
      ],
    },
  });

  console.log("\n--- POST-REPAIR DIAGNOSTIC CHECK ---");
  console.log(`  - Active Homepage URLs Remaining in DB: ${remainingHomepages}`);
  console.log(`  - Misclassified Careers Portal URLs Remaining in DB: ${remainingCareersPortal}`);

  console.log("\n=================================================");
  console.log("  ULTRA FAST REPAIR COMPLETED SUCCESSFULLY       ");
  console.log("=================================================");
}

runUltraFastRepair()
  .catch((err) => {
    console.error("Ultra Fast Repair Error:", err);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
