import { prisma } from '../src/lib/prisma';
async function run() {
  const succeeded = await prisma.startupLocationEnrichment.findMany({
    where: { status: 'SUCCEEDED' },
    include: { startup: { select: { name: true, website: true, domain: true, city: true } } }
  });
  for (const s of succeeded) {
    console.log(s.startup.name + ' | website: ' + s.website + ' | city: ' + s.startup.city + ' | locs: ' + s.locationsFound + ' | eligible: ' + s.locationsRadarEligible);
  }
}
run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
