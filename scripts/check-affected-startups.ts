import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { normalizeCompanyName } from "../src/lib/startup-radar/company-normalizer";

async function main() {
  const maxAgeCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  // Companies with dateless active jobs (fresh by fetchedAt), excluding the NOT bug.
  const datelessJobs = await prisma.job.findMany({
    where: {
      isActive: true,
      expiresAt: null,
      postedAtDate: null,
      fetchedAt: { gte: maxAgeCutoff },
      normalizedCompany: { not: null },
    },
    select: { normalizedCompany: true },
    take: 2000,
  });
  const companies = new Set(datelessJobs.map((j) => j.normalizedCompany as string));
  console.log("companies with dateless active jobs:", companies.size);

  // Of those, how many startups currently show activeJobCount=0?
  const startups = await prisma.startup.findMany({
    where: { activeJobCount: 0 },
    select: { id: true, name: true },
  });
  const affected = startups.filter((s) => companies.has(normalizeCompanyName(s.name)));
  console.log("startups with activeJobCount=0 that actually have dateless active jobs:", affected.length);
  for (const s of affected.slice(0, 10)) console.log(`  - ${s.name}`);
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
