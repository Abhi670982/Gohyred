import "dotenv/config";
import { prisma } from "../src/lib/prisma";

async function main() {
  const futureCutoff = new Date(Date.now() + 60 * 60 * 1000);
  const maxAgeCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  // Corrected NULL-safe equivalent of the outer NOT clause:
  const corrected = await prisma.job.count({
    where: {
      isActive: true,
      OR: [{ postedAtDate: null }, { postedAtDate: { lte: futureCutoff } }],
      normalizedCompany: "flexsin",
    },
  });
  console.log("corrected NULL-safe count for flexsin:", corrected);

  // Blast radius: startups whose activeJobCount=0 but which have dateless
  // active jobs (excluded from counts only by the NOT-NULL bug).
  const zeroCountStartups = await prisma.startup.findMany({
    where: { activeJobCount: 0 },
    select: { id: true, name: true, normalizedKey: false } as any,
    take: 5,
  }).catch(() => null);
  console.log("sample zero-count startups:", zeroCountStartups?.length ?? "n/a");

  const datelessActive = await prisma.job.count({
    where: {
      isActive: true,
      expiresAt: null,
      postedAtDate: null,
      fetchedAt: { gte: maxAgeCutoff },
    },
  });
  console.log("total dateless active jobs (fetched within 30d):", datelessActive);
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
