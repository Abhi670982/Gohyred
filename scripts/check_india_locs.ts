import { prisma } from '../src/lib/prisma';
async function run() {
  const locs = await prisma.startupLocation.findMany({
    where: { country: 'IN' },
    select: { address: true, city: true, country: true, precision: true, latitude: true, longitude: true, isRadarEligible: true, geocodeError: true, source: true, startupId: true },
    orderBy: { createdAt: 'desc' },
    take: 20
  });
  for (const l of locs) {
    console.log(l.city + ' | ' + l.precision + ' | lat: ' + l.latitude + ' | err: ' + l.geocodeError + ' | addr: ' + (l.address || '').substring(0, 80));
  }
  console.log('Total IN locs: ' + locs.length);
}
run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
