import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import { prisma } from '../lib/prisma';

async function investigate() {
  const times = await prisma.startup.findMany({
    where: { logoUrl: { contains: 'times-internet-logo' } },
    select: { id: true, name: true, domain: true, website: true, logoUrl: true }
  });

  const icons = await prisma.startup.findMany({
    where: { logoUrl: { contains: 'icon-48x48' } },
    select: { id: true, name: true, domain: true, website: true, logoUrl: true }
  });

  console.log('=== TIMES INTERNET MATCHES ===');
  console.log(JSON.stringify(times, null, 2));

  console.log('=== ICON-48X48 MATCHES ===');
  console.log(JSON.stringify(icons, null, 2));

  // Let's also check HTTP headers for these logo URLs
  const urls = [...times.map(t => t.logoUrl), ...icons.map(i => i.logoUrl)].filter(Boolean) as string[];

  console.log('\n=== TESTING HTTP RESPONSE HEADERS FOR CROSS-ORIGIN BLOCKING ===');
  for (const u of urls) {
    try {
      const res = await fetch(u, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
          'Sec-Fetch-Mode': 'no-cors',
          'Sec-Fetch-Dest': 'image'
        }
      });
      console.log(`\nURL: ${u}`);
      console.log(`Status: ${res.status}`);
      console.log(`Content-Type: ${res.headers.get('content-type')}`);
      console.log(`Cross-Origin-Resource-Policy (CORP): ${res.headers.get('cross-origin-resource-policy')}`);
      console.log(`Access-Control-Allow-Origin: ${res.headers.get('access-control-allow-origin')}`);
      console.log(`X-Frame-Options: ${res.headers.get('x-frame-options')}`);
      console.log(`Content-Security-Policy: ${res.headers.get('content-security-policy')}`);
    } catch (err: any) {
      console.log(`Fetch error for ${u}:`, err.message);
    }
  }
}

investigate().catch(console.error).finally(() => prisma.$disconnect());
