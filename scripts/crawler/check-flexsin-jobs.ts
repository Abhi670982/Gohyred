import "dotenv/config";
import { prisma } from '@/lib/prisma';
import { normalizeCompanyName } from '@/lib/startup-radar/company-normalizer';
import { getActiveJobWhereClause } from '@/lib/job-freshness';

async function main() {
  const s = await prisma.startup.findUnique({
    where: { slug: "flexsin" },
    select: { id: true, name: true, activeJobCount: true, dataSource: true, verified: true },
  });
  console.log("startup row:", JSON.stringify(s));
  const nc = normalizeCompanyName("Flexsin");
  console.log("normalizedCompany:", nc);
  const jobs = await prisma.job.count({
    where: { ...getActiveJobWhereClause(), normalizedCompany: nc },
  });
  console.log("active jobs for Flexsin (freshness clause):", jobs);
  const jobsByName = await prisma.job.count({
    where: { ...getActiveJobWhereClause(), company: { contains: "Flexsin", mode: "insensitive" } },
  });
  console.log("active jobs by name contains:", jobsByName);
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
