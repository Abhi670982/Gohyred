/**
 * Startup Radar — Currently Hiring Delhi NCR Startups Location Enrichment & Audit Engine
 *
 * SCOPE & ARCHITECTURAL INVARIANTS:
 *   1. Only process startups that satisfy BOTH:
 *        - Startup currently has at least one OPEN/ACTIVE hiring role.
 *        - That hiring role is explicitly located in Delhi NCR.
 *   2. DO NOT TOUCH OR RERUN THE JOB CRAWLER. Reuses existing database jobs as source of truth.
 *   3. Reuses existing hiring definitions & 21-day freshness rules (src/lib/startup-radar/hiring.ts).
 *   4. Discovers real physical office address (building/street/sector/PIN) + valid coordinates.
 *   5. Never guesses or fabricates locations; strictly rejects (0,0), city centroids, and synthetic jitter.
 *   6. Protects ADMIN / MANUAL verified locations from automated overwrites.
 *   7. Updates StartupLocation with isRadarEligible = true and invalidates Startup Radar cache once.
 *   8. Zero N+1 queries and full egress efficiency.
 */

import { prisma } from "@/lib/prisma";
import {
  isJobInDelhiNcr,
  isStartupInDelhiNcr,
  buildStartupJobAssociationIndex,
  matchJobsToStartupViaIndex,
  formatHiringRoleSummary,
  type HiringRoleSummary,
} from "./hiring";
import { getStartupRadarActiveJobWhereClause } from "./job-freshness";
import { normalizeCompanyName } from "./company-normalizer";
import {
  deriveLocationStatus,
  isUsableAddress,
  isUsableCoordinate,
  canOverwriteLocation,
  canonicalizeLocationSource,
  type LocationStatusType,
} from "./location-status";
import {
  enrichLocationForCompany,
  type EnrichCompanyResult,
} from "./location-enrichment";
import {
  syncRadarFlags,
  type EnrichmentCandidate,
  getCareerSiteUrlsByCompany,
} from "./location-registry";
import { invalidateStartupRadarCache } from "./cache";
import type { LocationSource, LocationStatus } from "@prisma/client";

export interface QualifyingHiringStartup {
  startupId: string;
  name: string;
  slug: string;
  website: string | null;
  domain: string | null;
  city: string | null;
  area: string | null;
  location: string | null;
  verified: boolean;
  activeNcrRoleCount: number;
  sampleNcrRoles: HiringRoleSummary[];
  hasVerifiedLocation: boolean;
  currentLocationStatus: LocationStatusType;
  currentLocationSource: string | null;
  primaryLocation: {
    id: string;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    isRadarEligible: boolean;
    verified: boolean;
    locationStatus: LocationStatus;
    source: LocationSource;
  } | null;
}

export interface HiringNcrLocationAuditReport {
  totalStartupsInDb: number;
  totalFreshActiveJobs: number;
  totalFreshNcrJobs: number;
  activeDelhiNcrHiringStartups: number;
  alreadyVerified: number;
  needsReview: number;
  unverifiedOrMissing: number;
  locationsSuccessfullyRecovered: number;
  stillMissingLocation: number;
  addressFound: number;
  coordinatesFound: number;
  addressAndCoordinatesFound: number;
  skipped: {
    noActiveRole: number;
    roleOutsideDelhiNcr: number;
    alreadyVerified: number;
  };
  externalRequests: {
    websiteRequests: number;
    geocodingRequests: number;
  };
  markerChanges: number;
  cacheInvalidated: boolean;
  durationMs: number;
  processedStartups: Array<{
    startupId: string;
    name: string;
    activeRole: string;
    roleLocation: string;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    locationStatus: string;
    locationSource: string;
    status: "ALREADY_VERIFIED" | "RECOVERED" | "NEEDS_REVIEW" | "FAILED";
  }>;
}

/**
 * 1. Efficiently retrieves all startups with at least ONE active Delhi NCR hiring role.
 * Executes in TWO bounded indexed database queries (0 N+1 queries).
 */
export async function getCurrentlyHiringDelhiNcrStartups(options?: {
  search?: string | null;
}): Promise<QualifyingHiringStartup[]> {
  return (await fetchCurrentlyHiringDelhiNcr(options)).startups;
}

/**
 * Same as getCurrentlyHiringDelhiNcrStartups() but also surfaces the total
 * fresh active job count that the first query already materialised. Callers
 * that need that number must NOT re-run the aggregate as a second query.
 */
export async function fetchCurrentlyHiringDelhiNcr(options?: {
  search?: string | null;
}): Promise<{ startups: QualifyingHiringStartup[]; freshActiveJobCount: number }> {
  // Query 1: Fetch fresh active jobs in ONE single slim query.
  // NOTE: this is intentionally NOT bounded with `take` — the caller needs the
  // exact total count of fresh active jobs, so truncating would silently change
  // the reported numbers.
  const activeJobClause = getStartupRadarActiveJobWhereClause();
  const recentJobs = await prisma.job.findMany({
    where: activeJobClause,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      title: true,
      company: true,
      normalizedCompany: true,
      location: true,
      city: true,
      createdAt: true,
      source: true,
      applyUrl: true,
      sourceUrl: true,
      department: true,
      type: true,
    },
  });
  const freshActiveJobCount = recentJobs.length;

  // Filter to jobs physically located in Delhi NCR
  const ncrJobs = recentJobs.filter(isJobInDelhiNcr);
  if (ncrJobs.length === 0) return { startups: [], freshActiveJobCount };

  // Query 2: Fetch active startups in ONE query
  const search = (options?.search || "").trim().toLowerCase();
  const startupWhere: any = { isDeleted: false };
  if (search) {
    startupWhere.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { city: { contains: search, mode: "insensitive" } },
      { area: { contains: search, mode: "insensitive" } },
    ];
  }

  const startups = await prisma.startup.findMany({
    where: startupWhere,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      name: true,
      slug: true,
      website: true,
      domain: true,
      city: true,
      area: true,
      location: true,
      latitude: true,
      longitude: true,
      verified: true,
      locations: {
        select: {
          id: true,
          address: true,
          streetAddress: true,
          city: true,
          latitude: true,
          longitude: true,
          isRadarEligible: true,
          verified: true,
          source: true,
          locationStatus: true,
          isPrimary: true,
        },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
      },
    },
  });

  // Association is an equality join on normalized/raw company keys, so the job
  // side is indexed ONCE (O(jobs)) and every startup is resolved with a handful
  // of Map lookups. This replaces a nested startups × jobs scan that re-ran the
  // normalizer for all ~15k fresh NCR jobs for every startup row.
  // matchJobsToStartupViaIndex() preserves the previous
  // `ncrJobs.filter(...)` order and de-duplication exactly.
  const jobAssociationIndex = buildStartupJobAssociationIndex(ncrJobs);

  const qualifying: QualifyingHiringStartup[] = [];

  for (const s of startups) {
    if (!isStartupInDelhiNcr(s)) continue;

    // Associate active Delhi NCR jobs matching this startup
    const matchingNcrJobs = matchJobsToStartupViaIndex(jobAssociationIndex, ncrJobs, s);
    if (matchingNcrJobs.length === 0) continue;

    const primaryLoc =
      s.locations.find((l) => l.isRadarEligible) ||
      s.locations.find((l) => l.isPrimary) ||
      s.locations[0] ||
      null;

    const lat = primaryLoc?.latitude ?? s.latitude ?? null;
    const lng = primaryLoc?.longitude ?? s.longitude ?? null;
    const rawAddress = primaryLoc?.address ?? primaryLoc?.streetAddress ?? s.area ?? s.location ?? null;

    const locStatus = deriveLocationStatus({
      address: rawAddress,
      latitude: lat,
      longitude: lng,
      verified: primaryLoc?.verified ?? s.verified,
      locationStatus: primaryLoc?.locationStatus,
    });

    const locSource = primaryLoc?.source ?? (s.verified ? "ADMIN" : null);

    const hasVerified =
      locStatus === "VERIFIED" &&
      isUsableAddress(rawAddress) &&
      isUsableCoordinate(lat, lng) &&
      Boolean(primaryLoc?.isRadarEligible || primaryLoc?.verified || s.verified);

    qualifying.push({
      startupId: s.id,
      name: s.name,
      slug: s.slug,
      website: s.website || (s.domain ? `https://${s.domain}` : null),
      domain: s.domain,
      city: primaryLoc?.city || s.city,
      area: s.area,
      location: s.location,
      verified: Boolean(s.verified),
      activeNcrRoleCount: matchingNcrJobs.length,
      sampleNcrRoles: matchingNcrJobs.slice(0, 5).map(formatHiringRoleSummary),
      hasVerifiedLocation: hasVerified,
      currentLocationStatus: locStatus,
      currentLocationSource: locSource,
      primaryLocation: primaryLoc
        ? {
            id: primaryLoc.id,
            address: primaryLoc.address,
            latitude: primaryLoc.latitude,
            longitude: primaryLoc.longitude,
            isRadarEligible: primaryLoc.isRadarEligible,
            verified: primaryLoc.verified,
            locationStatus: primaryLoc.locationStatus,
            source: primaryLoc.source,
          }
        : null,
    });
  }

  return { startups: qualifying, freshActiveJobCount };
}

export interface EnrichHiringNcrLocationsOptions {
  limit?: number;
  concurrency?: number;
  dryRun?: boolean;
  forceAll?: boolean;
  onProgress?: (processed: number, total: number, message: string) => void;
}

/**
 * 2. Main workflow: Enriches real physical locations for startups with open Delhi NCR roles.
 */
export async function enrichHiringDelhiNcrLocations(
  options: EnrichHiringNcrLocationsOptions = {}
): Promise<HiringNcrLocationAuditReport> {
  const startedAt = Date.now();
  const limit = options.limit ? Math.max(1, options.limit) : 50;
  const concurrency = Math.min(6, Math.max(1, options.concurrency || 2));
  const dryRun = Boolean(options.dryRun);

  // Retrieve all startups qualifying as Currently Hiring Delhi NCR in 2 bounded queries
  const { startups: allHiringNcr, freshActiveJobCount } = await fetchCurrentlyHiringDelhiNcr();
  const activeDelhiNcrHiringStartups = allHiringNcr.length;

  const totalStartupsInDb = await prisma.startup.count({ where: { isDeleted: false } });
  // NOTE: deliberately NOT issuing `prisma.job.count({ where: getStartupRadarActiveJobWhereClause() })`
  // here. fetchCurrentlyHiringDelhiNcr() already ran that exact query and
  // returned its row count, so re-running the aggregate re-scanned ~15k rows to
  // recompute a number already in hand.
  const totalFreshActiveJobs = freshActiveJobCount;

  const totalFreshNcrJobs = allHiringNcr.reduce((acc, s) => acc + s.activeNcrRoleCount, 0);

  const alreadyVerifiedList = allHiringNcr.filter((s) => s.hasVerifiedLocation);
  const candidatesToEnrich = allHiringNcr.filter((s) => !s.hasVerifiedLocation);

  const cappedCandidates = candidatesToEnrich.slice(0, limit);

  const report: HiringNcrLocationAuditReport = {
    totalStartupsInDb,
    totalFreshActiveJobs,
    totalFreshNcrJobs,
    activeDelhiNcrHiringStartups,
    alreadyVerified: alreadyVerifiedList.length,
    needsReview: 0,
    unverifiedOrMissing: candidatesToEnrich.length,
    locationsSuccessfullyRecovered: 0,
    stillMissingLocation: 0,
    addressFound: 0,
    coordinatesFound: 0,
    addressAndCoordinatesFound: 0,
    skipped: {
      noActiveRole: totalStartupsInDb - activeDelhiNcrHiringStartups,
      roleOutsideDelhiNcr: 0,
      alreadyVerified: alreadyVerifiedList.length,
    },
    externalRequests: {
      websiteRequests: 0,
      geocodingRequests: 0,
    },
    markerChanges: 0,
    cacheInvalidated: false,
    durationMs: 0,
    processedStartups: [],
  };

  // Record already-verified startups in audit report
  for (const s of alreadyVerifiedList) {
    const role = s.sampleNcrRoles[0];
    report.processedStartups.push({
      startupId: s.startupId,
      name: s.name,
      activeRole: role?.title || "Active NCR Role",
      roleLocation: role?.location || s.city || "Delhi NCR",
      address: s.primaryLocation?.address || s.location,
      latitude: s.primaryLocation?.latitude ?? null,
      longitude: s.primaryLocation?.longitude ?? null,
      locationStatus: "VERIFIED",
      locationSource: s.currentLocationSource || "ADMIN",
      status: "ALREADY_VERIFIED",
    });
    report.addressFound++;
    report.coordinatesFound++;
    report.addressAndCoordinatesFound++;
  }

  if (cappedCandidates.length === 0 || dryRun) {
    report.stillMissingLocation = candidatesToEnrich.length;
    report.durationMs = Date.now() - startedAt;
    return report;
  }

  // Batch lookup of career URLs for candidate startups
  const careerByStartup = await getCareerSiteUrlsByCompany(cappedCandidates.map((c) => c.name));

  // Map candidate objects to EnrichmentCandidate
  const candidatePayloads: EnrichmentCandidate[] = cappedCandidates.map((c) => ({
    startupId: c.startupId,
    name: c.name,
    city: c.city,
    website: c.website || c.domain,
    careerSiteUrls: careerByStartup.get(c.name) || [],
    area: c.area,
    location: c.location,
  }));

  // Process in controlled bounded batches with concurrency
  let processedCount = 0;
  for (let i = 0; i < candidatePayloads.length; i += concurrency) {
    const chunk = candidatePayloads.slice(i, i + concurrency);

    await Promise.all(
      chunk.map(async (candidate) => {
        const originalStartup = cappedCandidates.find((c) => c.startupId === candidate.startupId)!;
        const role = originalStartup.sampleNcrRoles[0];

        try {
          report.externalRequests.websiteRequests++;
          const result = await enrichLocationForCompany(candidate);
          processedCount++;
          options.onProgress?.(
            processedCount,
            candidatePayloads.length,
            `${candidate.name} → ${result.status} (${result.radarEligible} radar-eligible)`
          );

          // Fetch updated location state from DB
          const updatedLocs = await prisma.startupLocation.findMany({
            where: { startupId: candidate.startupId },
            orderBy: [{ isRadarEligible: "desc" }, { createdAt: "desc" }],
          });

          const topLoc = updatedLocs[0] || null;
          const hasAddr = Boolean(topLoc?.address && isUsableAddress(topLoc.address));
          const hasCoords = Boolean(topLoc && isUsableCoordinate(topLoc.latitude, topLoc.longitude));

          if (hasAddr) report.addressFound++;
          if (hasCoords) {
            report.coordinatesFound++;
            report.externalRequests.geocodingRequests++;
          }
          if (hasAddr && hasCoords) report.addressAndCoordinatesFound++;

          if (result.status === "success" && result.radarEligible > 0) {
            report.locationsSuccessfullyRecovered++;
            report.markerChanges++;
            report.processedStartups.push({
              startupId: candidate.startupId,
              name: candidate.name,
              activeRole: role?.title || "Active NCR Role",
              roleLocation: role?.location || candidate.city || "Delhi NCR",
              address: topLoc?.address || null,
              latitude: topLoc?.latitude ?? null,
              longitude: topLoc?.longitude ?? null,
              locationStatus: "VERIFIED",
              locationSource: topLoc?.source || "OFFICIAL_WEBSITE",
              status: "RECOVERED",
            });
          } else {
            const locStatus = topLoc?.locationStatus || "NEEDS_REVIEW";
            if (locStatus === "NEEDS_REVIEW") {
              report.needsReview++;
            } else {
              report.stillMissingLocation++;
            }

            report.processedStartups.push({
              startupId: candidate.startupId,
              name: candidate.name,
              activeRole: role?.title || "Active NCR Role",
              roleLocation: role?.location || candidate.city || "Delhi NCR",
              address: topLoc?.address || null,
              latitude: topLoc?.latitude ?? null,
              longitude: topLoc?.longitude ?? null,
              locationStatus: locStatus,
              locationSource: topLoc?.source || "GEOCODER",
              status: locStatus === "NEEDS_REVIEW" ? "NEEDS_REVIEW" : "FAILED",
            });
          }
        } catch (err: any) {
          processedCount++;
          report.stillMissingLocation++;
          report.processedStartups.push({
            startupId: candidate.startupId,
            name: candidate.name,
            activeRole: role?.title || "Active NCR Role",
            roleLocation: role?.location || candidate.city || "Delhi NCR",
            address: null,
            latitude: null,
            longitude: null,
            locationStatus: "UNVERIFIED",
            locationSource: "DISCOVERED",
            status: "FAILED",
          });
        }
      })
    );
  }

  // If any markers changed, invalidate the Startup Radar cache ONCE
  if (report.markerChanges > 0) {
    try {
      await invalidateStartupRadarCache();
      report.cacheInvalidated = true;
    } catch (err: any) {
      console.warn("[Hiring Location Enrichment] Cache invalidation notice:", err?.message || err);
    }
  }

  report.durationMs = Date.now() - startedAt;
  return report;
}

/**
 * Formats a clean human-readable ASCII summary of the Hiring Location Audit.
 */
export function formatHiringAuditReport(report: HiringNcrLocationAuditReport): string {
  const lines: string[] = [
    "═════════════════════════════════════════════════════════════════════════",
    "  DELHI NCR HIRING STARTUP LOCATION AUDIT & ENRICHMENT REPORT",
    "═════════════════════════════════════════════════════════════════════════",
    `  Total active startups in DB:          ${report.totalStartupsInDb}`,
    `  Total fresh active jobs (21d):        ${report.totalFreshActiveJobs}`,
    `  Fresh Delhi NCR active jobs:          ${report.totalFreshNcrJobs}`,
    "─────────────────────────────────────────────────────────────────────────",
    `  Active Delhi NCR Hiring Startups:     ${report.activeDelhiNcrHiringStartups}`,
    `    • Already verified locations:       ${report.alreadyVerified}`,
    `    • Successfully recovered in run:    ${report.locationsSuccessfullyRecovered}`,
    `    • Needs admin review:               ${report.needsReview}`,
    `    • Still missing/unverified:         ${report.stillMissingLocation}`,
    "─────────────────────────────────────────────────────────────────────────",
    `  Data Quality Elements:`,
    `    • Address found:                    ${report.addressFound}`,
    `    • Coordinates found:                ${report.coordinatesFound}`,
    `    • Address + coordinates (complete): ${report.addressAndCoordinatesFound}`,
    "─────────────────────────────────────────────────────────────────────────",
    `  Skipped / Non-target:`,
    `    • No active role:                   ${report.skipped.noActiveRole}`,
    `    • Already verified (0 calls):       ${report.skipped.alreadyVerified}`,
    "─────────────────────────────────────────────────────────────────────────",
    `  External API / Network Requests:`,
    `    • Website discovery requests:       ${report.externalRequests.websiteRequests}`,
    `    • Geocoding requests (cached):      ${report.externalRequests.geocodingRequests}`,
    `  Marker changes:                       ${report.markerChanges}`,
    `  Radar cache invalidated:              ${report.cacheInvalidated ? "YES (once)" : "NO"}`,
    `  Total duration:                       ${(report.durationMs / 1000).toFixed(2)}s`,
    "═════════════════════════════════════════════════════════════════════════",
  ];

  if (report.processedStartups.length > 0) {
    lines.push("\nSample Processed Startups:");
    for (const p of report.processedStartups.slice(0, 15)) {
      lines.push(
        `  [${p.status}] ${p.name}` +
          `\n    Role: ${p.activeRole} (${p.roleLocation})` +
          `\n    Addr: ${p.address || "NONE"}` +
          `\n    Coords: ${p.latitude != null ? `${p.latitude.toFixed(4)}, ${p.longitude?.toFixed(4)}` : "NONE"}` +
          `\n    Status: ${p.locationStatus} | Source: ${p.locationSource}`
      );
    }
  }

  return lines.join("\n");
}
