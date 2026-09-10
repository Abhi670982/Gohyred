import { prisma } from '../src/lib/prisma';

async function run() {
  const [startups, jobs, locations, enrichments, withCoords, radarEligible, backlog] = await Promise.all([
    prisma.startup.count(),
    prisma.job.count(),
    prisma.startupLocation.count(),
    prisma.startupLocationEnrichment.count(),
    prisma.startupLocation.count({ where: { latitude: { not: null }, longitude: { not: null } } }),
    prisma.startupLocation.count({ where: { isRadarEligible: true, latitude: { not: null }, longitude: { not: null } } }),
    prisma.startupLocation.findMany({
      where: {
        latitude: null,
        longitude: null,
        verified: true,
        precision: { in: ['EXACT_ADDRESS', 'BUILDING_OFFICE'] },
      },
      orderBy: { updatedAt: 'asc' },
      select: {
        id: true,
        startupId: true,
        address: true,
        city: true,
        country: true,
        precision: true,
        source: true,
        geocodeError: true,
        updatedAt: true,
      },
    }),
  ]);

  const eligibleStartups = await prisma.startupLocation.findMany({
    where: { isRadarEligible: true, latitude: { not: null }, longitude: { not: null } },
    select: { startupId: true },
  });

  console.log(JSON.stringify({
    counts: {
      startups,
      jobs,
      startupLocations: locations,
      startupLocationEnrichment: enrichments,
      locationsWithCoords: withCoords,
      radarEligibleLocations: radarEligible,
      radarEligibleStartups: new Set(eligibleStartups.map((s) => s.startupId)).size,
    },
    geocodeBacklog: backlog,
    backlogCount: backlog.length,
  }, null, 2));
}

run().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
