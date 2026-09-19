import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import { prisma } from '../lib/prisma';
import { isValidLogoUrl } from '../lib/startup-radar/logo-resolver';
import { invalidateStartupRadarCache } from '../lib/startup-radar/cache';

async function checkAndClean() {
  const startups = await prisma.startup.findMany({
    where: { logoUrl: { not: null } },
    select: { id: true, name: true, logoUrl: true }
  });

  console.log('Total startups with logoUrl in DB:', startups.length);
  let cleanedCount = 0;

  for (const s of startups) {
    if (!isValidLogoUrl(s.logoUrl)) {
      console.log(`Cleaning invalid/parking logo for "${s.name}": ${s.logoUrl}`);
      await prisma.startup.update({
        where: { id: s.id },
        data: { logoUrl: null }
      });
      cleanedCount++;
    }
  }

  console.log(`\nCleaned ${cleanedCount} invalid/parking logos.`);

  await invalidateStartupRadarCache();

  const finalWithLogo = await prisma.startup.count({ where: { logoUrl: { not: null } } });
  const finalNull = await prisma.startup.count({ where: { logoUrl: null } });
  console.log('Final DB Count with genuine logo:    ', finalWithLogo);
  console.log('Final DB Count with initials (null): ', finalNull);
}

checkAndClean()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
