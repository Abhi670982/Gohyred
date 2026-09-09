import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { getActiveJobWhereClause } from "../src/lib/job-freshness";

async function main() {
  const clause = getActiveJobWhereClause();
  const rows = await prisma.job.findMany({
    where: { company: { contains: "Flexsin", mode: "insensitive" } },
    select: {
      id: true, company: true, normalizedCompany: true, isActive: true,
      postedAtDate: true, expiresAt: true, fetchedAt: true,
    },
  });
  for (const j of rows) {
    // Mirror the freshness clause logic in JS for explanation
    const now = new Date();
    const maxAgeCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const futureCutoff = new Date(now.getTime() + 60 * 60 * 1000);
    const isActive = j.isActive === true;
    const notFuture = !(j.postedAtDate && j.postedAtDate > futureCutoff);
    const branch1 = j.expiresAt ? j.expiresAt > now : false;
    const branch2 = j.expiresAt === null && j.postedAtDate !== null && j.postedAtDate >= maxAgeCutoff;
    const branch3 = j.expiresAt === null && j.postedAtDate === null && j.fetchedAt >= maxAgeCutoff;
    const active = isActive && notFuture && (branch1 || branch2 || branch3);
    console.log(
      `${j.company} | nc=${j.normalizedCompany} | isActive=${j.isActive} | postedAtDate=${j.postedAtDate} | fetchedAt=${j.fetchedAt.toISOString()} | passesFreshness=${active}`
    );
  }
  const counted = await prisma.job.count({ where: { ...clause, normalizedCompany: "flexsin" } });
  console.log("jobs counted active for normalizedCompany=flexsin:", counted);
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
