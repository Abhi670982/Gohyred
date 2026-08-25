import { prisma } from '../src/lib/prisma';

function normalizeCompanyName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

async function main() {
  const startups = await prisma.startup.findMany({
    where: { logoUrl: null },
  });

  console.log(`Found ${startups.length} startups without logos.`);
  let updated = 0;

  // Pre-fetch all jobs with logos to avoid thousands of queries
  const jobsWithLogos = await prisma.job.findMany({
    where: { companyLogo: { not: "" } },
    select: { company: true, companyLogo: true }
  });

  console.log(`Found ${jobsWithLogos.length} jobs with logos.`);

  const logoMap = new Map<string, string>();
  for (const job of jobsWithLogos) {
    if (job.companyLogo) {
      logoMap.set(normalizeCompanyName(job.company), job.companyLogo);
    }
  }

  for (const startup of startups) {
    const normalized = normalizeCompanyName(startup.name);
    const logoUrl = logoMap.get(normalized);
    if (logoUrl) {
      await prisma.startup.update({
        where: { id: startup.id },
        data: { logoUrl }
      });
      updated++;
    }
  }

  console.log(`Updated ${updated} startups with logos!`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
