import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

import { rebuildPublicDataset } from "@/lib/startup-radar/service";
import Supercluster from "supercluster";

async function main() {
  const startups = await rebuildPublicDataset();
  const kpmg = startups.find((s) => s.name.toLowerCase().includes("kpmg"));
  console.log("KPMG found:", !!kpmg, kpmg?.name, kpmg?.latitude, kpmg?.longitude);

  const validStartups = startups.filter((s) => s.latitude != null && s.longitude != null);
  console.log("Total valid startups with coordinates:", validStartups.length);

  const points = validStartups.map((s) => ({
    type: "Feature" as const,
    properties: { id: s.id, name: s.name },
    geometry: { type: "Point" as const, coordinates: [s.longitude as number, s.latitude as number] },
  }));

  const cluster = new Supercluster({ radius: 80, maxZoom: 18, minZoom: 0 });
  cluster.load(points as any);

  // Check clusters across zoom levels 10 to 18 around Gurugram / Cyber City bbox
  // [minLng, minLat, maxLng, maxLat]
  const bbox: [number, number, number, number] = [77.0, 28.4, 77.2, 28.6];

  for (let z = 10; z <= 18; z++) {
    const items = cluster.getClusters(bbox, z);
    const kpmgStandalone = items.find((f: any) => !f.properties?.cluster && f.properties?.name?.includes("KPMG"));
    const clusters = items.filter((f: any) => f.properties?.cluster);
    console.log(`Zoom ${z}: Total items in CyberCity bbox: ${items.length} (Clusters: ${clusters.length}, Standalone: ${items.length - clusters.length})`);
    if (kpmgStandalone) {
      console.log(`  -> KPMG is STANDALONE marker at zoom ${z}`);
    } else {
      // Find which cluster contains KPMG
      let foundInCluster = false;
      for (const c of clusters) {
        const leaves = cluster.getLeaves(c.properties.cluster_id, 100);
        if (leaves.some((l: any) => l.properties?.name?.includes("KPMG"))) {
          console.log(`  -> KPMG is inside cluster ${c.properties.cluster_id} (point_count: ${c.properties.point_count}) at [${c.geometry.coordinates}]`);
          foundInCluster = true;
          break;
        }
      }
      if (!foundInCluster) {
        console.log(`  -> KPMG NOT FOUND in bbox at zoom ${z}`);
      }
    }
  }
}

main().catch(console.error).finally(() => process.exit(0));
