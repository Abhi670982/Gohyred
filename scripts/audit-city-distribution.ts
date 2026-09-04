#!/usr/bin/env tsx
import { prisma } from "../src/lib/prisma";

async function main() {
  const startups = await prisma.startup.findMany({
    select: { name: true, city: true, location: true, area: true, latitude: true, longitude: true, activeJobCount: true, dataSource: true, verified: true },
  });

  // City distribution
  const byCity = new Map<string, number>();
  for (const s of startups) {
    const c = s.city || "(null)";
    byCity.set(c, (byCity.get(c) || 0) + 1);
  }
  console.log("── City field distribution:");
  for (const [c, n] of Array.from(byCity.entries()).sort((a, b) => b[1] - a[1])) {
    console.log(`   ${n}\t${c}`);
  }

  // Suspicious companies (global companies that shouldn't be Delhi startups)
  const suspiciousNames = ["MongoDB", "Zscaler", "OpenAI", "Canva", "Stripe", "Snowflake", "Supabase"];
  console.log("\n── Specific suspects:");
  for (const s of startups) {
    if (suspiciousNames.some(n => s.name.toLowerCase().includes(n.toLowerCase()))) {
      console.log(`   ${s.name} | city="${s.city}" | loc="${s.location}" | lat=${s.latitude} lng=${s.longitude} | jobs=${s.activeJobCount} | src=${s.dataSource} | verified=${s.verified}`);
    }
  }

  // In-region startups whose city is NOT one of the 5 NCR cities (potential wrong city labels)
  const validCities = ["delhi", "new delhi", "gurugram", "gurgaon", "noida", "greater noida", "faridabad", "ghaziabad"];
  console.log("\n── Startups with non-NCR city labels (potential mislabels):");
  for (const s of startups) {
    const c = (s.city || "").toLowerCase();
    if (!validCities.some(v => c.includes(v))) {
      console.log(`   ${s.name} | city="${s.city}" | area="${s.area}" | lat=${s.latitude} lng=${s.longitude} | jobs=${s.activeJobCount} | src=${s.dataSource}`);
    }
  }

  await prisma.$disconnect();
}
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });