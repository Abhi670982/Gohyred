import "dotenv/config";
import { prisma } from "../src/lib/prisma";

async function main() {
  const jobs = await prisma.job.findMany({
    where: { company: { contains: "Flexsin", mode: "insensitive" } },
    select: {
      id: true, title: true, company: true, normalizedCompany: true,
      isActive: true, postedAtDate: true, expiresAt: true, fetchedAt: true,
    },
    take: 5,
  });
  console.log(JSON.stringify(jobs, null, 2));
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
