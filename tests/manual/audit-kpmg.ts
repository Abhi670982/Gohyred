import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

import { prisma } from "@/lib/prisma";
import { normalizeCompanyName } from "@/lib/startup-radar/company-normalizer";
import { isWithinDelhiNcr } from "@/lib/startup-radar/location-registry";
import { isStartupInDelhiNcr } from "@/lib/startup-radar/hiring";

import { getRadarMarkerForStartup, getRadarMarkerByStartup } from "@/lib/startup-radar/location-registry";
import { rebuildPublicDataset } from "@/lib/startup-radar/service";
import { getCachedPublicStartups } from "@/lib/startup-radar/cache";

async function main() {
  console.log("=== 1. SEARCH STARTUPS FOR KPMG ===");
  const startups = await prisma.startup.findMany({
    where: {
      OR: [
        { name: { contains: "kpmg", mode: "insensitive" } },
        { slug: { contains: "kpmg", mode: "insensitive" } },
      ],
    },
    include: {
      locations: true,
      locationEnrichment: true,
    },
  });

  console.log(`Found ${startups.length} startup(s) matching 'kpmg':`);
  for (const s of startups) {
    console.log(JSON.stringify(s, null, 2));
  }

  console.log("\n=== 2. ALL STARTUP LOCATIONS FOR KPMG ===");
  const locs = await prisma.startupLocation.findMany({
    where: {
      OR: [
        { startupId: { in: startups.map((s) => s.id) } },
        { address: { contains: "kpmg", mode: "insensitive" } },
      ],
    },
  });
  console.log(`Found ${locs.length} location(s):`);
  for (const l of locs) {
    console.log(JSON.stringify(l, null, 2));
  }

  console.log("\n=== 3. PUBLIC DATASET REBUILD INSPECTION ===");
  const publicDataset = await rebuildPublicDataset();
  const kpmgInPublic = publicDataset.filter((s) =>
    s.name.toLowerCase().includes("kpmg") || s.slug.toLowerCase().includes("kpmg")
  );
  console.log(`KPMG in rebuildPublicDataset: ${kpmgInPublic.length}`);
  for (const k of kpmgInPublic) {
    console.log("Public Entry:", JSON.stringify(k, null, 2));
  }

  console.log("\n=== 4. CACHED PUBLIC DATASET INSPECTION ===");
  const cached = await getCachedPublicStartups<any[]>();
  const kpmgInCache = (cached || []).filter((s: any) =>
    s.name.toLowerCase().includes("kpmg") || s.slug.toLowerCase().includes("kpmg")
  );
  console.log(`KPMG in getCachedPublicStartups: ${kpmgInCache.length}`);
  for (const k of kpmgInCache) {
    console.log("Cached Entry:", JSON.stringify(k, null, 2));
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
