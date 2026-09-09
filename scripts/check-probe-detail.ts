import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { normalizeCompanyName } from "../src/lib/startup-radar/company-normalizer";

async function main() {
  const probe = ["GAPL Group", "StarZen", "Framework Ventures", "Internshala", "Orangewood Labs", "Hiring Campus", "Flexsin"];
  for (const name of probe) {
    const rows = await prisma.startup.findMany({
      where: { name },
      select: { id: true, name: true, slug: true, activeJobCount: true, dataSource: true },
    });
    const nc = normalizeCompanyName(name);
    const jobCount = await prisma.job.count({
      where: { isActive: true, normalizedCompany: nc },
    });
    console.log(`${name}:`);
    for (const r of rows) {
      console.log(`  startup id=${r.id} slug=${r.slug} activeJobCount=${r.activeJobCount} source=${r.dataSource}`);
    }
    console.log(`  isActive=true jobs for nc="${nc}": ${jobCount}`);
  }
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
