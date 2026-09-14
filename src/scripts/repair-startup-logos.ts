import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import { prisma } from '../lib/prisma';
import { extractDomain, isValidLogoUrl } from '../lib/startup-radar/logo-resolver';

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

async function runBackfill() {
  console.log('=== Starting Startup Domain & Logo Data Repair ===');

  // 1. Clean invalid single-character or corrupt logoUrls
  const startupsWithBadLogos = await prisma.startup.findMany({
    where: { logoUrl: { not: null } },
    select: { id: true, name: true, logoUrl: true }
  });

  let cleanedBadLogos = 0;
  for (const s of startupsWithBadLogos) {
    if (!isValidLogoUrl(s.logoUrl)) {
      await prisma.startup.update({
        where: { id: s.id },
        data: { logoUrl: null }
      });
      cleanedBadLogos++;
    }
  }
  console.log(`Cleaned ${cleanedBadLogos} invalid 1-character/corrupt logoUrls from Startup records.`);

  // 2. Sync website & domain from startup_location_enrichment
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
  console.log(`Synced ${syncedFromEnrichment} websites & domains from Location Enrichment.`);

  // 3. For startups that still lack a domain, discover from their Job URLs
  const startupsWithoutDomain = await prisma.startup.findMany({
    where: { domain: null },
    select: { id: true, name: true, slug: true }
  });

  console.log(`Processing ${startupsWithoutDomain.length} startups without domain via Job URLs...`);

  let resolvedFromJobs = 0;
  for (const s of startupsWithoutDomain) {
    // Find jobs for this company
    const jobs: any[] = await prisma.$queryRaw`
      SELECT "applyUrl", "sourceUrl"
      FROM "jobs"
      WHERE LOWER("company") = LOWER(${s.name}) AND ("applyUrl" IS NOT NULL OR "sourceUrl" IS NOT NULL)
      LIMIT 10;
    `;

    let discoveredDomain: string | null = null;
    let discoveredWebsite: string | null = null;

    for (const j of jobs) {
      if (j.applyUrl) {
        discoveredDomain = extractDomainFromUrlOrAts(j.applyUrl);
        if (discoveredDomain) {
          discoveredWebsite = `https://${discoveredDomain}`;
          break;
        }
      }
      if (j.sourceUrl) {
        discoveredDomain = extractDomainFromUrlOrAts(j.sourceUrl);
        if (discoveredDomain) {
          discoveredWebsite = `https://${discoveredDomain}`;
          break;
        }
      }
    }

    if (discoveredDomain) {
      await prisma.startup.update({
        where: { id: s.id },
        data: {
          domain: discoveredDomain,
          website: discoveredWebsite
        }
      });
      resolvedFromJobs++;
    }
  }

  console.log(`Discovered & saved ${resolvedFromJobs} domains from matching Job records.`);

  // 4. Report final stats
  const total = await prisma.startup.count();
  const withDomain = await prisma.startup.count({ where: { domain: { not: null } } });
  const withWebsite = await prisma.startup.count({ where: { website: { not: null } } });
  const withValidLogo = await prisma.startup.count({ where: { logoUrl: { not: null } } });

  console.log('\n=== Final Startup Data Stats ===');
  console.log(`Total Startups: ${total}`);
  console.log(`Startups with valid domain:  ${withDomain}`);
  console.log(`Startups with valid website: ${withWebsite}`);
  console.log(`Startups with direct logoUrl: ${withValidLogo}`);
}

runBackfill()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
