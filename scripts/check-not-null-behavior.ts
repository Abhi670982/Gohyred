import "dotenv/config";
import { prisma } from "../src/lib/prisma";

async function main() {
  // Direct NOT+gte on postedAtDate — does it exclude NULL rows?
  const notGte = await prisma.job.count({
    where: { isActive: true, NOT: { postedAtDate: { gt: new Date() } }, normalizedCompany: "flexsin" },
  });
  console.log("count with NOT postedAtDate gt now:", notGte);

  const notGte2 = await prisma.job.count({
    where: { isActive: true, NOT: { postedAtDate: { lte: new Date() } }, normalizedCompany: "flexsin" },
  });
  console.log("count with NOT postedAtDate lte now:", notGte2);

  // And the full clause shape for the dateless branch only:
  const datelessBranch = await prisma.job.count({
    where: {
      isActive: true,
      expiresAt: null,
      postedAtDate: null,
      fetchedAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
      normalizedCompany: "flexsin",
    },
  });
  console.log("count dateless branch:", datelessBranch);
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
