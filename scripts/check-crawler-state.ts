import "dotenv/config";
import { prisma } from "../src/lib/prisma";

async function main() {
  const [jobs, startups, locations, enrichment] = await Promise.all([
    prisma.job.count(),
    prisma.startup.count(),
    prisma.startupLocation.count(),
    prisma.startupLocationEnrichment.count(),
  ]);
  console.log(`jobs=${jobs} startups=${startups} startup_locations=${locations} enrichment=${enrichment}`);

  const statuses = await prisma.startupLocationEnrichment.groupBy({ by: ["status"], _count: true });
  console.log("enrichment statuses:", statuses.map((s) => `${s.status}=${s._count}`).join(", "));

  // Startups created recently (the crawler test window)
  const recent = await prisma.startup.findMany({
    where: { createdAt: { gte: new Date(Date.now() - 1000 * 60 * 60) } },
    select: { name: true, slug: true, activeJobCount: true, dataSource: true },
    orderBy: { createdAt: "desc" },
  });
  console.log(`startups created in last hour: ${recent.length}`);
  for (const s of recent) console.log(`  + ${s.name} (jobs=${s.activeJobCount}, src=${s.dataSource})`);

  // New jobs?
  const recentJobs = await prisma.job.count({ where: { fetchedAt: { gte: new Date(Date.now() - 1000 * 60 * 60) } } });
  console.log(`jobs fetched in last hour: ${recentJobs}`);

  // Enrichment rows for the new startups
  if (recent.length > 0) {
    const enr = await prisma.startupLocationEnrichment.count({
      where: { startupId: { in: recent.map((r) => (r as any).id || "") } },
    });
  }
  const dupCheck = await prisma.startupLocationEnrichment.groupBy({ by: ["startupId"], _count: true, having: { startupId: { _count: { gt: 1 } } } });
  console.log(`duplicate enrichment rows: ${dupCheck.length}`);
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
