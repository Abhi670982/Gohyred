import { prisma } from "@/lib/prisma";
import { getOrRebuildPublicStartups } from "@/lib/startup-radar/cache";
import { getRadarMarkerByStartup } from "@/lib/startup-radar/location-registry";
import { REGIONS } from "@/lib/startup-radar/constants";
import type { Startup } from "@/components/startup-radar/startup-card";

/**
 * Coordinate guard: Startup Radar serves Delhi NCR only. Startups whose stored
 * coordinates fall outside the NCR envelope are excluded from the public
 * dataset so no out-of-region marker can ever be displayed. Rows without
 * coordinates yet keep their existing behavior.
 */
function isWithinDelhiNcr(latitude: number | null, longitude: number | null): boolean {
  if (latitude == null || longitude == null) return true;
  const [south, west, north, east] = REGIONS["Delhi NCR"].bounds;
  return latitude >= south && latitude <= north && longitude >= west && longitude <= east;
}

/** Projection used for every public dataset rebuild. */
export const PUBLIC_STARTUP_SELECT = {
  id: true,
  name: true,
  slug: true,
  logoUrl: true,
  website: true,
  domain: true,
  description: true,
  sector: true,
  fundingStage: true,
  location: true,
  area: true,
  city: true,
  latitude: true,
  longitude: true,
  employeeCountRange: true,
  verified: true,
  dataSource: true,
  activeJobCount: true,
  createdAt: true,
} as const;

/**
 * Map a startup row to its public dataset entry.
 *
 * DATA-INTEGRITY RULE: crawler-discovered startups were historically stamped
 * with city-centroid coordinates geocoded from job locations (the root cause
 * of the fake clusters). Those legacy values are NEVER served again. A crawler
 * startup's coordinates come exclusively from its verified registry location
 * (isRadarEligible). Coordinate-less startups remain in the dataset for the
 * list/grid views but carry null latitude/longitude, so they produce NO map
 * marker until a real office is verified. Manually curated startups keep
 * their coordinates as before.
 */
async function buildPublicEntries(rows: Array<Record<string, any>>): Promise<Startup[]> {
  const crawlerRows = rows.filter((s) => s.dataSource === "crawler");
  const markers =
    crawlerRows.length > 0 ? await getRadarMarkerByStartup(crawlerRows.map((s) => s.id)) : new Map<string, any>();

  return rows
    .filter((s) => s.activeJobCount > 0)
    .map((s) => {
      const entry: Record<string, any> = { ...s };
      if (s.dataSource === "crawler") {
        const marker = markers.get(s.id);
        entry.latitude = marker ? marker.latitude : null;
        entry.longitude = marker ? marker.longitude : null;
        if (marker && marker.city) entry.city = marker.city;
        if (marker && marker.address) entry.location = marker.address;
      }
      entry.hiring = true;
      entry.createdAt = s.createdAt instanceof Date ? s.createdAt.toISOString() : String(s.createdAt);
      return entry as Startup;
    })
    .filter((s: any) => isWithinDelhiNcr(s.latitude, s.longitude));
}

export async function rebuildPublicDataset(): Promise<Startup[]> {
  // Fetch verified startups or crawler-discovered startups (with precomputed activeJobCount)
  const startups = await prisma.startup.findMany({
    where: { OR: [{ verified: true }, { dataSource: "crawler" }] },
    orderBy: { createdAt: "desc" },
    select: PUBLIC_STARTUP_SELECT,
  });

  // If no verified startups, fallback to all startups
  if (startups.length === 0) {
    const fallback = await prisma.startup.findMany({
      orderBy: { createdAt: "desc" },
      select: PUBLIC_STARTUP_SELECT,
    });
    if (fallback.length === 0) return [];
    return buildPublicEntries(fallback as any);
  }

  return buildPublicEntries(startups as any);
}

/**
 * Retrieve the full public dataset of startups for Startup Radar.
 * Uses L1 (memory) and L2 (Redis) cache with single-flight rebuild protection.
 */
export async function getPublicStartupsDataset(): Promise<Startup[]> {
  const result = await getOrRebuildPublicStartups<Startup[]>(rebuildPublicDataset);
  return result || [];
}
