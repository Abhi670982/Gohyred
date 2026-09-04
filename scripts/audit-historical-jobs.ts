#!/usr/bin/env tsx
import { prisma } from "../src/lib/prisma";
import { normalizeCompanyName } from "../src/lib/startup-radar/company-normalizer";

const NCR_KEYWORDS = ["delhi", "gurugram", "gurgaon", "noida", "faridabad", "ghaziabad", "greater noida", "new delhi"];

function isNcrText(t: string | null | undefined): boolean {
  if (!t) return false;
  const l = t.toLowerCase();
  return NCR_KEYWORDS.some(k => l.includes(k));
}

const TARGETS = [
  "OpenAI", "Canva", "SoftSolvate", "FynTune Solution Private Limited", "Suparshva Swabs (I)",
  "VAYUZ Technologies", "Manikaran Power Limited", "J.S. Furnishing Pvt.Ltd.",
  "EXCEL MARITIME & LOGISTICS PVT LTD", "Grant Thornton Bharat LLP",
  "PaySprint Private Limited", "Avenir Design Studio", "LUXASIA", "GoTymeX",
  "Funding Societies | Modalku Group", "Portcast", "Weekday AI (YC W21)", "Recrew AI",
  "Aistra", "ETS", "Balancian Life", "Enn Dee Marbles", "ThinkVerge",
];

async function main() {
  for (const name of TARGETS) {
    const nc = normalizeCompanyName(name);
    const jobs = await prisma.job.findMany({
      where: { normalizedCompany: nc },
      select: { id: true, title: true, location: true, city: true, isActive: true, source: true, postedAtDate: true },
      orderBy: { fetchedAt: "desc" },
      take: 50,
    });
    const allNcr = jobs.filter(j => isNcrText(j.location) || isNcrText(j.city));
    const allNonNcr = jobs.filter(j => !isNcrText(j.location) && !isNcrText(j.city));
    console.log(`\n◆ ${name} (normalized="${nc}")`);
    console.log(`   total jobs: ${jobs.length} | NCR: ${allNcr.length} | non-NCR: ${allNonNcr.length} | active: ${jobs.filter(j => j.isActive).length}`);
    if (allNcr.length > 0) {
      for (const j of allNcr.slice(0, 6)) {
        console.log(`     NCR job: [${j.source}] "${j.title}" loc="${j.location}" city="${j.city}" active=${j.isActive}`);
      }
    } else if (allNonNcr.length > 0) {
      for (const j of allNonNcr.slice(0, 4)) {
        console.log(`     non-NCR: [${j.source}] loc="${j.location}" city="${j.city}" active=${j.isActive}`);
      }
    } else {
      console.log(`     (no jobs found)`);
    }
  }
  await prisma.$disconnect();
}
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });