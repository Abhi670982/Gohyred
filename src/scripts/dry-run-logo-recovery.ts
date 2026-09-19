import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import { prisma } from '../lib/prisma';
import { discoverWebsiteLogo } from '../lib/startup-radar/website-logo-finder';
import { extractDomain } from '../lib/startup-radar/logo-resolver';

async function dryRun() {
  console.log('=== STARTUP LOGO RECOVERY (DRY RUN — NO DB WRITES) ===\n');

  // Sample target companies from user prompt + random stale records
  const namedTargets = [
    'Centricity',
    'CCN News 24',
    'Unimonks',
    'Zoe Nutrition',
    'Agentropic',
    'Agni Plywood',
    'Kapoor Creation',
    'Preemptive Technofield',
    'Softcrayons IT Education',
    'Swiggy',
    'Zomato',
    'Urban Company',
    'Happiest Minds Technologies',
    'RegisterKaro',
    'S&P Global',
    'OneSpan',
    'OpenAI'
  ];

  const results: Array<{
    company: string;
    domain: string | null;
    currentLogoUrl: string | null;
    discoveredLogoUrl: string | null;
    result: 'REAL_LOGO' | 'NO_LOGO' | 'FAILED' | 'SKIPPED';
  }> = [];

  for (const name of namedTargets) {
    const startup = await prisma.startup.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
      select: { id: true, name: true, logoUrl: true, domain: true, website: true }
    });

    const companyName = startup?.name || name;
    const website = startup?.website || (startup?.domain ? `https://${startup.domain}` : null);
    const domain = startup?.domain || (website ? extractDomain(website) : null);
    const currentLogoUrl = startup?.logoUrl || null;

    let discoveredLogoUrl: string | null = null;
    let result: 'REAL_LOGO' | 'NO_LOGO' | 'FAILED' | 'SKIPPED' = 'NO_LOGO';

    if (!website && !domain) {
      result = 'SKIPPED';
    } else {
      try {
        const target = website || domain!;
        discoveredLogoUrl = await discoverWebsiteLogo(target);
        if (discoveredLogoUrl) {
          result = 'REAL_LOGO';
        } else {
          result = 'NO_LOGO';
        }
      } catch (err: any) {
        result = 'FAILED';
      }
    }

    results.push({
      company: companyName,
      domain,
      currentLogoUrl,
      discoveredLogoUrl,
      result
    });

    console.log(`Company:             ${companyName}`);
    console.log(`Domain:              ${domain || '<none>'}`);
    console.log(`Current DB Logo:     ${currentLogoUrl || '<null>'}`);
    console.log(`Discovered Logo:     ${discoveredLogoUrl || '<none>'}`);
    console.log(`Result:              ${result}`);
    console.log('--------------------------------------------------');
  }

  console.log('\n=== DRY RUN SUMMARY ===');
  const realCount = results.filter(r => r.result === 'REAL_LOGO').length;
  const noLogoCount = results.filter(r => r.result === 'NO_LOGO').length;
  const failedCount = results.filter(r => r.result === 'FAILED').length;
  const skippedCount = results.filter(r => r.result === 'SKIPPED').length;

  console.log(`Total Inspected:     ${results.length}`);
  console.log(`REAL_LOGO:           ${realCount}`);
  console.log(`NO_LOGO:             ${noLogoCount}`);
  console.log(`FAILED:              ${failedCount}`);
  console.log(`SKIPPED:             ${skippedCount}`);
  console.log('\n(No database writes performed)');
}

dryRun()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
