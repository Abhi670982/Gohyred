import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { normalizeCompanyName } from "../src/lib/startup-radar/company-normalizer";
import { getActiveJobWhereClause } from "../src/lib/job-freshness";

async function main() {
  const clause = getActiveJobWhereClause();
  const probe = ["GAPL Group", "StarZen", "Framework Ventures", "Internshala", "Orangewood Labs", "Hiring Campus"];
  for (const name of probe) {
    const nc = normalizeCompanyName(name);
    const startup = await prisma.startup.findFirst({
      where: { name },
      select: { id: true, name: true, activeJobCount: true },
    });
    const count = await prisma.job.count({ where: { ...clause, normalizedCompany: nc } });
    console.log(`${name} | nc="${nc}" | stored=${startup?.activeJobCount ?? "NO ROW"} | fresh-count=${count}`);
  }
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
