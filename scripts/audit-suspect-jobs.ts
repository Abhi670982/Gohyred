#!/usr/bin/env tsx
/**
 * Read-only: for each out-of-region startup, determine if it has genuine
 * Delhi NCR jobs (i.e. evidence of a real Delhi NCR presence).
 */
import { prisma } from "../src/lib/prisma";
import { normalizeCompanyName } from "../src/lib/startup-radar/company-normalizer";

// Product scope from src/lib/startup-radar/constants.ts REGIONS['Delhi NCR']
const BOUNDS: [number, number, number, number] = [28.20, 76.80, 28.90, 77.60];

const NCR_KEYWORDS = ["delhi", "gurugram", "gurgaon", "noida", "faridabad", "ghaziabad", "greater noida", "new delhi"];

function isNcrText(t: string | null | undefined): boolean {
  if (!t) return false;
  const l = t.toLowerCase();
  return NCR_KEYWORDS.some(k => l.includes(k));
}

async function main() {
  const startups = await prisma.startup.findMany({
    where: { latitude: { not: null }, longitude: { not: null } },
    select: { id: true, name: true, city: true, latitude: true, longitude: true, activeJobCount: true },
  });

  const outOfRegion = startups.filter(s => {
    const [south, west, north, east] = BOUNDS;
    return !(s.latitude! >= south && s.latitude! <= north && s.longitude! >= west && s.longitude! <= east);
  });

  console.log(`Out-of-region startups: ${outOfRegion.length}\n`);
  let catA = 0, catC = 0, unknown = 0;

  for (const s of outOfRegion) {
    const jobs = await prisma.job.findMany({
      where: { normalizedCompany: normalizeCompanyName(s.name) },
      select: { id: true, location: true, city: true, isActive: true, source: true },
    });
    const active = jobs.filter(j => j.isActive);
    const ncrJobs = active.filter(j => isNcrText(j.location) || isNcrText(j.city));
    const nonNcrActive = active.filter(j => !isNcrText(j.location) && !isNcrText(j.city));

    let verdict: string;
    if (ncrJobs.length > 0) {
      verdict = "A";
      catA++;
    } else if (active.length === 0) {
      verdict = "?";
      unknown++;
    } else {
      verdict = "C";
      catC++;
    }
    console.log(`[${verdict}] ${s.name} | city=${s.city} | jobs=${s.activeJobCount} | active=${active.length} NCR=${ncrJobs.length} nonNCR=${nonNcrActive.length}`);
    if (nonNcrActive.length > 0) {
      const locs = Array.from(new Set(nonNcrActive.slice(0, 5).map(j => `${j.location || "(blank)"} [${j.source}]`)));
      console.log(`      non-NCR job locations: ${JSON.stringify(locs)}`);
    }
  }

  console.log(`\nCategory A (has Delhi NCR jobs → fix coords): ${catA}`);
  console.log(`Category C (no Delhi NCR jobs → exclude from Radar): ${catC}`);
  console.log(`Unknown (no active jobs matched): ${unknown}`);

  await prisma.$disconnect();
}
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });