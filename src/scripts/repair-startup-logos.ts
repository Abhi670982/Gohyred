import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import { prisma } from '../lib/prisma';
import { extractDomain, isValidLogoUrl } from '../lib/startup-radar/logo-resolver';
import { discoverWebsiteLogo } from '../lib/startup-radar/website-logo-finder';
import { invalidateStartupRadarCache } from '../lib/startup-radar/cache';

const CONCURRENCY_LIMIT = 6;

function extractDomainFromUrlOrAts(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const trimmed = url.trim();
    const u = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');

    // Skip general aggregation / social job portals that don't have company-specific subdomains
    if (
      host.includes('linkedin.com') ||
      host.includes('indeed.com') ||
      host.includes('glassdoor.com') ||
      host.includes('internshala.com') ||
      host.includes('wellfound.com') ||
      host.includes('naukri.com') ||
      host.includes('jobhai.com') ||
      host.includes('jooble.org')
    ) {
      return null;
    }

    // Lever: jobs.lever.co/<company>/...
    if (host === 'jobs.lever.co' || host === 'lever.co') {
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts[0]) return `${parts[0].toLowerCase()}.com`;
    }

    // Greenhouse: job-boards.greenhouse.io/<company>/... or boards.greenhouse.io/<company>/...
    if (host.includes('greenhouse.io')) {
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts[0] && parts[0] !== 'embed') return `${parts[0].toLowerCase()}.com`;
    }

    // SmartRecruiters: jobs.smartrecruiters.com/<company>/...
    if (host.includes('smartrecruiters.com')) {
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts[0]) return `${parts[0].toLowerCase()}.com`;
    }

    // Ashby: jobs.ashbyhq.com/<company>/... or <company>.ashbyhq.com
    if (host.includes('ashbyhq.com')) {
      if (host.startsWith('jobs.ashbyhq.com')) {
        const parts = u.pathname.split('/').filter(Boolean);
        if (parts[0]) return `${parts[0].toLowerCase()}.com`;
      } else {
        const sub = host.split('.')[0];
        if (sub && sub !== 'jobs') return `${sub.toLowerCase()}.com`;
      }
    }

    // Workday: <company>.wd5.myworkdayjobs.com/...
    if (host.includes('myworkdayjobs.com')) {
      const sub = host.split('.')[0];
      if (sub) return `${sub.toLowerCase()}.com`;
    }

    // Direct company career portal: careers.swiggy.com -> swiggy.com
    const cleanHost = host.replace(/^(careers|jobs|career|apply|corp|about)\./, '');
    return cleanHost.includes('.') ? cleanHost : null;
  } catch {
    return null;
  }
}

async function runLogoRepair() {
  console.log('=== STARTING PRODUCTION STARTUP LOGO RECOVERY & REPAIR ===\n');

  // 1. Sync website & domain from startup_location_enrichment for any missing domains
  const enrichments = await prisma.startupLocationEnrichment.findMany({
    where: { website: { not: null } },
    select: { startupId: true, website: true }
  });

  let syncedFromEnrichment = 0;
  for (const e of enrichments) {
    if (!e.website) continue;
    const domain = extractDomain(e.website);
    await prisma.startup.update({
      where: { id: e.startupId },
      data: {
        website: e.website,
        domain: domain || undefined
      }
    });
    syncedFromEnrichment++;
  }
  if (syncedFromEnrichment > 0) {
    console.log(`Synced ${syncedFromEnrichment} websites & domains from Location Enrichment.`);
  }

  // 2. Query all startups that have stale or invalid logoUrls
  // (contains google.com/s2/favicons, gstatic, unavatar, duckduckgo, or failed isValidLogoUrl)
  const allStartupsWithLogo = await prisma.startup.findMany({
    where: { logoUrl: { not: null } },
    select: {
      id: true,
      name: true,
      slug: true,
      domain: true,
      website: true,
      logoUrl: true
    }
  });

  const targets = allStartupsWithLogo.filter(s => {
    if (!s.logoUrl) return false;
    const lower = s.logoUrl.toLowerCase();
    const isStaleScraper =
      lower.includes('google.com/s2/favicons') ||
      lower.includes('gstatic.com') ||
      lower.includes('unavatar.io') ||
      lower.includes('duckduckgo.com') ||
      lower.endsWith('.ico');
    return isStaleScraper || !isValidLogoUrl(s.logoUrl);
  });

  console.log(`Total Startups with logoUrl: ${allStartupsWithLogo.length}`);
  console.log(`Target Startups with stale/scraper/invalid logoUrls: ${targets.length}`);
  console.log(`Untouched Startups with valid genuine direct logos: ${allStartupsWithLogo.length - targets.length}\n`);

  if (targets.length === 0) {
    console.log('No stale logo records to repair. All logoUrls are valid!');
    return;
  }

  // In-memory domain/logo cache to avoid redundant network requests for identical domains
  const domainLogoCache = new Map<string, string | null>();

  let recoveredCount = 0;
  let nullCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  const sampleRecovered: Array<{ name: string; domain: string; logoUrl: string }> = [];

  // Helper to process a single startup record
  async function processStartup(startup: typeof targets[0], index: number, total: number) {
    const domainKey = (startup.domain || extractDomain(startup.website) || '').toLowerCase();
    const targetUrl = startup.website || (startup.domain ? `https://${startup.domain}` : null);

    let discoveredLogoUrl: string | null = null;
    let status: 'RECOVERED' | 'NULL' | 'SKIPPED' | 'FAILED' = 'NULL';

    if (!targetUrl && !domainKey) {
      // No domain or website available -> set to null
      await prisma.startup.update({
        where: { id: startup.id },
        data: { logoUrl: null }
      });
      status = 'SKIPPED';
      skippedCount++;
    } else {
      try {
        if (domainKey && domainLogoCache.has(domainKey)) {
          discoveredLogoUrl = domainLogoCache.get(domainKey) || null;
        } else {
          discoveredLogoUrl = await discoverWebsiteLogo(targetUrl || domainKey);
          if (domainKey) {
            domainLogoCache.set(domainKey, discoveredLogoUrl);
          }
        }

        if (discoveredLogoUrl) {
          await prisma.startup.update({
            where: { id: startup.id },
            data: { logoUrl: discoveredLogoUrl }
          });
          status = 'RECOVERED';
          recoveredCount++;
          if (sampleRecovered.length < 15) {
            sampleRecovered.push({
              name: startup.name,
              domain: domainKey || startup.website || 'unknown',
              logoUrl: discoveredLogoUrl
            });
          }
        } else {
          await prisma.startup.update({
            where: { id: startup.id },
            data: { logoUrl: null }
          });
          status = 'NULL';
          nullCount++;
        }
      } catch (err: any) {
        await prisma.startup.update({
          where: { id: startup.id },
          data: { logoUrl: null }
        });
        status = 'FAILED';
        failedCount++;
      }
    }

    if (index % 25 === 0 || index === total) {
      console.log(
        `[${index}/${total}] ${startup.name} (${domainKey || 'no-domain'}) -> ${status} ${
          discoveredLogoUrl ? `[${discoveredLogoUrl.slice(0, 60)}...]` : ''
        }`
      );
    }
  }

  // Process in controlled batches
  for (let i = 0; i < targets.length; i += CONCURRENCY_LIMIT) {
    const chunk = targets.slice(i, i + CONCURRENCY_LIMIT);
    await Promise.all(
      chunk.map((startup, chunkIndex) => processStartup(startup, i + chunkIndex + 1, targets.length))
    );
  }

  // 3. Invalidate Redis / in-memory cache
  console.log('\nInvalidating Startup Radar cache layers...');
  await invalidateStartupRadarCache();

  // 4. Report final results
  const finalTotal = await prisma.startup.count();
  const finalWithValidLogo = await prisma.startup.count({ where: { logoUrl: { not: null } } });
  const finalNullLogo = await prisma.startup.count({ where: { logoUrl: null } });

  console.log('\n==================================================');
  console.log('           REPAIR & RECOVERY COMPLETE             ');
  console.log('==================================================');
  console.log(`Total Stale Records Processed:     ${targets.length}`);
  console.log(`Genuine Logos Recovered & Saved:   ${recoveredCount}`);
  console.log(`No Website Logo Found (Set Null):  ${nullCount}`);
  console.log(`Skipped (No Domain/Website):       ${skippedCount}`);
  console.log(`Failed during fetch (Set Null):    ${failedCount}`);
  console.log('--------------------------------------------------');
  console.log(`Total Startups in DB:              ${finalTotal}`);
  console.log(`Startups with Real Direct Logo:    ${finalWithValidLogo}`);
  console.log(`Startups with Initials (Null):     ${finalNullLogo}`);
  console.log('==================================================\n');

  if (sampleRecovered.length > 0) {
    console.log('Sample Recovered Genuine Logos:');
    sampleRecovered.forEach((s, idx) => {
      console.log(` ${idx + 1}. ${s.name} (${s.domain}) -> ${s.logoUrl}`);
    });
  }
}

runLogoRepair()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
