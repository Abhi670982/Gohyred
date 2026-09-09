import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { normalizeCompanyName } from "../src/lib/startup-radar/company-normalizer";
import { getActiveJobWhereClause } from "../src/lib/job-freshness";
import { invalidateStartupRadarCache } from "../src/lib/startup-radar/cache";

/**
 * One-off repair: recompute activeJobCount for startups that were undercounted
 * by the freshness NOT-NULL bug (dateless active jobs were silently dropped
 * from counts). Bounded: only startups whose stored count is 0 but which have
 * active jobs per the FIXED clause. Touches no jobs, no locations, no
 * enrichment rows. Invalidates the Radar cache ONCE when any count changed
 * (dataset membership changes — hidden companies gain visibility).
 */
async function main() {
  const clause = getActiveJobWhereClause();

  // Startups the bug hid: stored count 0.
  const zeroStartups = await prisma.startup.findMany({
    where: { activeJobCount: 0 },
    select: { id: true, name: true, activeJobCount: true },
  });

  // Active jobs for those companies in ONE grouped query (no N+1).
  const names = zeroStartups.map((s) => s.name);
  const lowered = Array.from(new Set(names.map((n) => normalizeCompanyName(n)).filter(Boolean)));
  const jobs = await prisma.job.findMany({
    where: { ...clause, normalizedCompany: { in: lowered } },
    select: { normalizedCompany: true },
    take: 5000,
  });
  const countByCompany = new Map<string, number>();
  for (const j of jobs) {
    if (j.normalizedCompany) countByCompany.set(j.normalizedCompany, (countByCompany.get(j.normalizedCompany) || 0) + 1);
  }

  let updated = 0;
  for (const s of zeroStartups) {
    const nc = normalizeCompanyName(s.name);
    const correct = countByCompany.get(nc) || 0;
    if (correct !== s.activeJobCount) {
      await prisma.startup.update({ where: { id: s.id }, data: { activeJobCount: correct } });
      updated++;
      if (correct > 0) console.log(`  + ${s.name}: 0 → ${correct}`);
    }
  }
  console.log(`startups recomputed: ${updated} of ${zeroStartups.length} zero-count candidates`);

  if (updated > 0) {
    await invalidateStartupRadarCache();
    console.log("Radar cache invalidated ONCE (dataset membership changed).");
  } else {
    console.log("No count changes — cache untouched.");
  }
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
