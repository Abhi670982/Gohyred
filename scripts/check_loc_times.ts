import { prisma } from '../src/lib/prisma';
async function run() {
  const locs = await prisma.startupLocation.findMany({
    where: { country: 'IN', geocodeError: { contains: 'outside India' } },
    select: { address: true, city: true, createdAt: true, updatedAt: true, geocodeError: true },
    take: 5
  });
  for (const l of locs) {
    console.log('created: ' + l.createdAt.toISOString() + ' | updated: ' + l.updatedAt.toISOString() + ' | ' + l.city);
  }
}
run().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
