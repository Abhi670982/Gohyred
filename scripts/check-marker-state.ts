import { prisma } from '../src/lib/prisma';

async function main() {
  const rows = await prisma.startupLocation.findMany({
    where: { latitude: { not: null } },
    select: {
      address: true, city: true, latitude: true, longitude: true,
      isRadarEligible: true, isPrimary: true, precision: true, source: true,
      startup: { select: { name: true, dataSource: true, city: true, activeJobCount: true } },
    },
  });
  console.log(`locations with coordinates: ${rows.length}`);
  for (const r of rows) {
    console.log(`${r.startup.name} [${r.startup.dataSource}] -> (${r.latitude}, ${r.longitude}) eligible=${r.isRadarEligible} primary=${r.isPrimary} precision=${r.precision}`);
    console.log(`  addr: ${r.address}`);
    console.log(`  startup.city=${r.startup.city} activeJobs=${r.startup.activeJobCount}`);
  }
  const failedCool = await prisma.startupLocationEnrichment.groupBy({ by: ['lastErrorCategory'], where: { status: 'FAILED' }, _count: true });
  console.log('FAILED categories:', JSON.stringify(failedCool));
  const succeeded = await prisma.startupLocationEnrichment.count({ where: { status: 'SUCCEEDED' } });
  console.log('SUCCEEDED enrichment rows:', succeeded);
}

main().then(() => prisma.$disconnect()).catch(e => { console.error(e); process.exit(1); });
