/* eslint-disable */
import "dotenv/config";
import { prisma } from '@/lib/prisma';
import { isWithinDelhiNcr } from '@/lib/startup-radar/location-registry';
import { REGIONS } from '@/lib/startup-radar/constants';

async function main() {
  console.log("=== DB INTEGRITY AUDIT ===");

  // A. duplicate startups (normalized name)
  const startups = await prisma.startup.findMany({ select: { id: true, name: true, slug: true } });
  const byName = new Map<string, number>();
  for (const s of startups) {
    const k = s.name.toLowerCase().trim();
    byName.set(k, (byName.get(k) || 0) + 1);
  }
  const dupStartups = Array.from(byName.entries()).filter(([, c]) => c > 1);
  console.log(`A. duplicate startup names: ${dupStartups.length}`);
  for (const [n, c] of dupStartups.slice(0, 5)) console.log(`   ${n} x${c}`);

  // B. duplicate startup_locations per startup+address
  const locs = await prisma.startupLocation.findMany({
    select: { id: true, startupId: true, address: true, latitude: true, longitude: true, isRadarEligible: true, precision: true, source: true, sourceUrl: true, geocodeError: true, updatedAt: true },
  });
  const locKey = new Map<string, number>();
  for (const l of locs) {
    const k = `${l.startupId}|${(l.address || "").toLowerCase()}`;
    locKey.set(k, (locKey.get(k) || 0) + 1);
  }
  const dupLocs = Array.from(locKey.entries()).filter(([, c]) => c > 1);
  console.log(`B. duplicate startup_location rows (startup+address): ${dupLocs.length}`);

  // C. one enrichment row per startup
  const enr = await prisma.startupLocationEnrichment.findMany({ select: { startupId: true } });
  const enrCount = new Map<string, number>();
  for (const e of enr) enrCount.set(e.startupId, (enrCount.get(e.startupId) || 0) + 1);
  const dupEnr = Array.from(enrCount.entries()).filter(([, c]) => c > 1);
  console.log(`C. duplicate enrichment rows: ${dupEnr.length}`);

  // D. coordinate validity
  let invalid = 0, partial = 0;
  for (const l of locs) {
    if ((l.latitude == null) !== (l.longitude == null)) partial++;
    if (l.latitude != null && (l.latitude < -90 || l.latitude > 90 || l.longitude! < -180 || l.longitude! > 180)) invalid++;
  }
  console.log(`D. partial coords (one null): ${partial} | out-of-range: ${invalid}`);

  // E. NCR eligibility correctness
  const eligible = locs.filter((l) => l.isRadarEligible);
  const eligibleOutsideNcr = eligible.filter((l) => !isWithinDelhiNcr(l.latitude, l.longitude));
  console.log(`E. radar-eligible rows: ${eligible.length} | eligible but OUTSIDE NCR: ${eligibleOutsideNcr.length}`);

  // F. legacy crawler centroids still on startup rows (must never be served)
  const crawlerWithCoords = await prisma.startup.count({ where: { dataSource: "crawler", latitude: { not: null } } });
  console.log(`F. crawler startups with legacy coordinates on row: ${crawlerWithCoords} (serving path ignores these)`);

  // G. collision groups
  const groups = new Map<string, string[]>();
  for (const l of eligible) {
    const k = `${l.latitude!.toFixed(4)},${l.longitude!.toFixed(4)}`;
    groups.set(k, [...(groups.get(k) || []), l.address || ""]);
  }
  const collisions = Array.from(groups.entries()).filter(([, a]) => a.length > 1);
  console.log(`G. coordinate collision groups: ${collisions.length}`);
  for (const [k, a] of collisions) console.log(`   ${k} → ${a.length} companies`);

  // H. recent location rows (last 2 hours — the drainer output)
  const cutoff = new Date(Date.now() - 1000 * 60 * 120);
  const recent = locs.filter((l) => l.updatedAt >= cutoff);
  console.log(`H. location rows updated in last 2h: ${recent.length}`);
  for (const r of recent) {
    const st = (await prisma.startup.findUnique({ where: { id: r.startupId }, select: { name: true } }))?.name;
    console.log(`   • ${st}: [${r.precision}] eligible=${r.isRadarEligible} lat=${r.latitude ?? "NULL"} src=${r.source}`);
    console.log(`     ${r.address}`);
    if (r.geocodeError) console.log(`     err: ${r.geocodeError.slice(0, 80)}`);
  }
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
