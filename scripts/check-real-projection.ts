import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { getRadarMarkerByStartup } from "../src/lib/startup-radar/location-registry";

async function main() {
  // Reproduce the real /api/map/startups projection for crawler startups
  const crawlerRows = await prisma.startup.findMany({
    where: { dataSource: "crawler" },
    select: { id: true, name: true, activeJobCount: true },
  });
  const ids = crawlerRows.map((r) => r.id);
  console.log(`crawler startups: ${ids.length}`);

  const t0 = Date.now();
  const markers = await getRadarMarkerByStartup(ids);
  console.log(`getRadarMarkerByStartup: ${markers.size} markers in ${Date.now() - t0}ms (2 bounded queries)`);

  for (const [id, m] of markers) {
    const s = crawlerRows.find((r) => r.id === id);
    console.log(`  marker: ${s?.name} → (${m.latitude}, ${m.longitude}) [${m.precision}]`);
  }

  // The served dataset entries with coordinates:
  const withCoords = crawlerRows
    .filter((r) => r.activeJobCount > 0 && markers.has(r.id))
    .map((r) => ({ name: r.name, ...markers.get(r.id) }));
  console.log(`served markers (activeJobCount>0): ${withCoords.length}`);
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
