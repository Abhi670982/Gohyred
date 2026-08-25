import { prisma } from '../src/lib/prisma';

async function main() {
  const total = await prisma.startup.count();
  const geocoded = await prisma.startup.count({ where: { latitude: { not: null } } });
  const withoutLatLng = await prisma.startup.count({ where: { latitude: null } });
  
  console.log('Total startups:', total);
  console.log('With lat/lng (visible on map):', geocoded);
  console.log('Without lat/lng (not on map):', withoutLatLng);

  // Sample some without lat/lng to understand why
  const samples = await prisma.startup.findMany({
    where: { latitude: null },
    select: { name: true, city: true, location: true, dataSource: true },
    take: 10,
  });
  console.log('\nSample startups without coordinates:');
  samples.forEach(s => console.log(' -', s.name, '|', s.city, '|', s.location, '| source:', s.dataSource));
}

main().catch(console.error).finally(() => process.exit());
