import { prisma } from "@/lib/prisma";
import { getOrRebuildPublicStartups } from "@/lib/startup-radar/cache";
import { getRadarMarkerByStartup } from "@/lib/startup-radar/location-registry";
import { REGIONS } from "@/lib/startup-radar/constants";
import { computeStartupHiringMap } from "@/lib/startup-radar/hiring";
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
  // Denormalised availability flag. One LEFT JOIN on an existing 1:1 relation —
  // no address is ever selected into the public dataset payload.
  emailEnrichment: { select: { hasOutreachEmail: true } },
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
  const startupIds = rows.map((s) => s.id);
  const [markers, hiringMap] = await Promise.all([
    startupIds.length > 0 ? getRadarMarkerByStartup(startupIds) : Promise.resolve(new Map<string, any>()),
    rows.length > 0 ? computeStartupHiringMap(rows as any) : Promise.resolve(new Map<string, any>()),
  ]);

  return rows
    .map((s) => {
      const entry: Record<string, any> = { ...s };
      // Flatten the denormalised availability flag; drop the relation itself so
      // the cached dataset stays flat and small.
      entry.hasOutreachEmail = Boolean(s.emailEnrichment?.hasOutreachEmail);
      delete entry.emailEnrichment;
      const marker = markers.get(s.id);
      if (marker) {
        entry.latitude = marker.latitude;
        entry.longitude = marker.longitude;
        if (marker.city) entry.city = marker.city;
        if (marker.address) entry.location = marker.address;
      } else {
        if (s.dataSource === "crawler") {
          // Enforce DATA-INTEGRITY RULE: strip fake city-centroid coordinates.
          // These startups will now have null coordinates and won't show on the map,
          // remaining in the admin queue for manual exact-location verification.
          entry.latitude = null;
          entry.longitude = null;
        } else {
          entry.latitude = s.latitude ?? null;
          entry.longitude = s.longitude ?? null;
        }
      }

      const hiringStatus = hiringMap.get(s.id);
      const isCurrentlyHiring = hiringStatus?.currentlyHiring ?? false;
      const roleCount = hiringStatus?.hiringRoleCount ?? 0;

      entry.currentlyHiring = isCurrentlyHiring;
      entry.hiringRoleCount = roleCount;
      entry.hiringRoles = hiringStatus?.hiringRoles ?? [];
      entry.hiring = isCurrentlyHiring;
      entry.activeJobCount = roleCount;
      entry.createdAt = s.createdAt instanceof Date ? s.createdAt.toISOString() : String(s.createdAt);
      return entry as Startup;
    })
    .filter((s: any) => isWithinDelhiNcr(s.latitude, s.longitude));
}

export async function rebuildPublicDataset(): Promise<Startup[]> {
  // Fetch verified startups, crawler-discovered startups, imported startups, or startups with verified registry locations (excluding soft-deleted)
  const startups = await prisma.startup.findMany({
    where: {
      isDeleted: false,
      OR: [
        { verified: true },
        { dataSource: "crawler" },
        { dataSource: "imported" },
        { dataSource: "discovery" },
        { dataSource: "manual" },
        { locations: { some: { isRadarEligible: true } } },
      ],
    },
    orderBy: { createdAt: "desc" },
    select: PUBLIC_STARTUP_SELECT,
  });

  // If no verified startups, fallback to all non-deleted startups
  if (startups.length === 0) {
    const fallback = await prisma.startup.findMany({
      where: { isDeleted: false },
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
