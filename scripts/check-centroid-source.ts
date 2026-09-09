import "dotenv/config";
import { prisma } from "../src/lib/prisma";

async function main() {
  // Companies serving identical coordinates — check their raw rows
  const names = ["NPS Prism", "J.S. Furnishing Pvt.Ltd.", "techcarrot", "Bain & Company", "OpenAI", "Deloitte"];
  for (const name of names) {
    const s = await prisma.startup.findFirst({
      where: { name },
      select: { id: true, name: true, slug: true, latitude: true, longitude: true, city: true, location: true, dataSource: true, verified: true, activeJobCount: true, createdAt: true, updatedAt: true },
    });
    console.log(JSON.stringify(s));
  }
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
