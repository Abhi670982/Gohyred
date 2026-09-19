import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import { prisma } from '../lib/prisma';
import {
  resolveStartupLogoUrl,
  getStartupLogoCandidateUrls,
  getInitials,
  getInitialsScheme
} from '../lib/startup-radar/logo-resolver';

async function verifyLogos() {
  const targetCompanies = [
    'Centricity',
    'CCN News 24',
    'Unimonks',
    'Zoe Nutrition',
    'Agentropic',
    'Agni Plywood',
    'Kapoor Creation',
    'Preemptive Technofield',
    'Softcrayons IT Education',
    'StarZen',
    'Manikaran Power Limited',
    'Swiggy',
    'Zomato',
    'PhonePe',
    'Razorpay',
    'Meesho',
    'Dream11',
    'Urban Company',
    'Lenskart',
    'Happiest Minds Technologies',
    'RegisterKaro',
    'S&P Global',
    'OneSpan',
    'OpenAI',
    'Databricks',
    'ServiceNow',
    'CompletelyUnknownStartupWithoutOnlinePresenceXYZ'
  ];

  console.log('=== VERIFYING TARGET COMPANY LOGO RESOLUTION & MAP/POPUP ALIGNMENT ===\n');

  for (const name of targetCompanies) {
    const startup = await prisma.startup.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
      select: { id: true, name: true, logoUrl: true, domain: true, website: true, activeJobCount: true }
    }) || {
      name,
      logoUrl: null,
      domain: null,
      website: null,
      activeJobCount: 0
    };

    const resolved = resolveStartupLogoUrl(startup);
    const candidates = getStartupLogoCandidateUrls(startup);
    const mapPrimary = candidates[0] || null;
    const isAligned = resolved === mapPrimary;
    const initials = getInitials(name);
    const scheme = getInitialsScheme(name);

    console.log(`Company: "${name}"`);
    console.log(`  DB logoUrl:          ${startup.logoUrl || '<null>'}`);
    console.log(`  DB domain:           ${startup.domain || '<null>'}`);
    console.log(`  DB website:          ${startup.website || '<null>'}`);
    console.log(`  Map Primary URL:     ${mapPrimary || '<null>'}`);
    console.log(`  StartupLogo URL:     ${resolved || '<null>'}`);
    console.log(`  URLs Aligned:        ${isAligned ? 'YES (100% Match)' : 'NO (MISMATCH)'}`);
    console.log(`  Fallback Count:      ${candidates.length}`);
    console.log(`  Candidates:          ${JSON.stringify(candidates)}`);
    console.log(`  Render Mode:         ${resolved ? 'LOGO_IMAGE' : 'INITIALS_AVATAR (' + initials + ', BG: ' + scheme.bg + ')'}`);
    console.log('--------------------------------------------------');
  }
}

verifyLogos().catch(console.error).finally(() => prisma.$disconnect());
