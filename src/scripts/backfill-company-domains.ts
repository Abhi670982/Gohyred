import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import { prisma } from '../lib/prisma';
import {
  getCanonicalCompanyDomain,
  isRealCompanyDomain
} from '../lib/startup-radar/company-domains';
import { invalidateStartupRadarCache } from '../lib/startup-radar/cache';

async function fastBackfill() {
  console.log('=== Fast Direct Startup Domains & Logos Backfill ===');

  const startups = await prisma.startup.findMany({
    select: { id: true, name: true, slug: true, domain: true, website: true, logoUrl: true }
  });

  console.log(`Loaded ${startups.length} startups.`);

  let updatedCount = 0;
  let cleanedBlockedCount = 0;
  const updates: Array<{ id: string; domain: string; website: string }> = [];

  for (const s of startups) {
    let currentDomain = s.domain;

    // Check if current domain is blocked (ATS or aggregator)
    if (currentDomain && !isRealCompanyDomain(currentDomain)) {
      cleanedBlockedCount++;
      currentDomain = null;
    }

    // Resolve proper domain
    let resolvedDomain = currentDomain;

    if (!resolvedDomain) {
      resolvedDomain = getCanonicalCompanyDomain(s.name);
    }

    if (resolvedDomain && (resolvedDomain !== s.domain || !s.website)) {
      updates.push({
        id: s.id,
        domain: resolvedDomain,
        website: s.website || `https://${resolvedDomain}`
      });
    }
  }

  console.log(`Applying ${updates.length} updates...`);

  for (const u of updates) {
    await prisma.startup.update({
      where: { id: u.id },
      data: {
        domain: u.domain,
        website: u.website
      }
    });
    updatedCount++;
  }

  console.log(`\nResults:`);
  console.log(`- Blocked/ATS domains cleaned: ${cleanedBlockedCount}`);
  console.log(`- Startup records updated with verified domain/website: ${updatedCount}`);

  // Invalidate cache
  try {
    await invalidateStartupRadarCache();
    console.log('- Startup Radar cache invalidated successfully.');
  } catch (err: any) {
    console.warn(`- Cache invalidation warning: ${err.message}`);
  }

  const finalWithDomain = await prisma.startup.count({ where: { domain: { not: null } } });
  const finalWithWebsite = await prisma.startup.count({ where: { website: { not: null } } });
  console.log(`\nFinal state:`);
  console.log(`- Startups with domain: ${finalWithDomain} / ${startups.length}`);
  console.log(`- Startups with website: ${finalWithWebsite} / ${startups.length}`);
}

fastBackfill()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
