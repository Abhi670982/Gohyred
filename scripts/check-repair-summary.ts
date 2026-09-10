import "dotenv/config";
import { prisma } from "../src/lib/prisma";

async function main() {
  const zeroCount = await prisma.startup.count({ where: { activeJobCount: 0 } });
  const oneCount = await prisma.startup.count({ where: { activeJobCount: 1 } });
  const total = await prisma.startup.count();
  console.log(`startups total: ${total} | activeJobCount=0: ${zeroCount} | =1: ${oneCount}`);

  // The dataset filter is activeJobCount > 0 → how many are map-list eligible?
  const visible = await prisma.startup.count({ where: { activeJobCount: { gt: 0 } } });
  console.log(`startups with activeJobCount>0 (map-list eligible): ${visible}`);

  // Flexsin end-state
  const flexsin = await prisma.startup.findUnique({
    where: { slug: "flexsin" },
    select: { name: true, activeJobCount: true, latitude: true, longitude: true },
  });
  console.log("Flexsin:", JSON.stringify(flexsin));
}

main().then(() => prisma.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
