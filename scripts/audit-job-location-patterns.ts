#!/usr/bin/env tsx
/**
 * Read-only: analyze job location strings that could create false-positive
 * Delhi NCR startups (multi-city, remote, pan-India patterns).
 */
import { prisma } from "../src/lib/prisma";

const PATTERNS: { name: string; re: RegExp }[] = [
  { name: "Delhi + other metro (Bangalore/Bengaluru/Chennai/Hyderabad/Pune/Mumbai)", re: /delhi[\s,/&-]+(bangalore|bengaluru|chennai|hyderabad|pune|mumbai)/i },
  { name: "Remote-India / Pan-India / Anywhere", re: /(remote[\s,/-]*(india|delhi)?|pan india|anywhere in india|work from anywhere)/i },
  { name: "Multi-city (2+ cities)", re: /(delhi|gurugram|gurgaon|noida|faridabad|ghaziabad).*(bangalore|bengaluru|chennai|hyderabad|pune|mumbai|kolkata|kochi|ahmedabad)/i },
  { name: "Location ends with 'IN' or state-only", re: /^\s*[A-Z]{2},?\s*IN\s*$/ },
];

async function main() {
  const activeJobs = await prisma.job.findMany({
    where: { isActive: true },
    select: { id: true, company: true, location: true, city: true, source: true, normalizedCompany: true },
  });
  console.log(`Total active jobs: ${activeJobs.length}`);

  const flagged = new Map<string, any[]>();
  for (const p of PATTERNS) flagged.set(p.name, []);

  const delhiJobs: any[] = [];
  for (const j of activeJobs) {
    const loc = `${j.location || ""} ${j.city || ""}`;
    const lower = loc.toLowerCase();
    if (/delhi|gurugram|gurgaon|noida|faridabad|ghaziabad|ncr/.test(lower)) delhiJobs.push(j);
    for (const p of PATTERNS) {
      if (p.re.test(lower)) {
        flagged.get(p.name)!.push(j);
      }
    }
  }

  console.log(`Jobs with any Delhi NCR keyword: ${delhiJobs.length}`);
  for (const [name, jobs] of flagged) {
    console.log(`\n── ${name}: ${jobs.length}`);
    const companies = new Set(jobs.map(j => j.company));
    console.log(`   unique companies: ${companies.size}`);
    for (const j of jobs.slice(0, 12)) {
      console.log(`   - [${j.source}] ${j.company} | loc="${j.location || ""}" city="${j.city || ""}" (${j.id.slice(0, 8)})`);
    }
  }

  await prisma.$disconnect();
}

main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });