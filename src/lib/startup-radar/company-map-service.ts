/**
 * Company Map Metadata & Identity Resolution Service
 *
 * Provides deterministic server-side company resolution and hiring map queries.
 * Strictly additive — uses existing Job data as READ-ONLY input.
 * Does NOT alter Find Jobs queries or pipeline logic.
 */

import { prisma } from "@/lib/prisma";
import { normalizeCompanyName } from "./company-normalizer";
import { CompanyMapMetadata, CompanyMapAlias, CompanyMapSource, MapHiringStatus, MapSourceHealth, MapSourceType } from "@prisma/client";

export type MetadataWithAliasesAndSources = CompanyMapMetadata & {
  aliases: CompanyMapAlias[];
  sources: CompanyMapSource[];
};

export interface ResolvedIdentity {
  metadata: CompanyMapMetadata;
  canonicalKey: string;
  displayName: string;
  matchedBy: "canonicalKey" | "displayName" | "alias";
  matchedString: string;
}

export type TrustBadgeType = "SOURCE_VERIFIED" | "CAREERS_VERIFIED" | "CURATED" | "UNVERIFIED";

export interface DerivedHiringDecision {
  hiringStatus: MapHiringStatus;
  activeJobCount: number | null;
  trustBadge: TrustBadgeType;
  evidenceType: MapSourceType | null;
  lastVerifiedAt: Date | null;
}

export interface MapCompanyResult {
  id: string;
  canonicalKey: string;
  displayName: string;
  city: string;
  region: string | null;
  country: string;
  latitude: number;
  longitude: number;
  sector: string | null;
  fundingStage: string | null;
  activeJobsCount: number | null; // NULLABLE: null = count unmeasured/unavailable
  hiringStatus: MapHiringStatus;
  trustBadge: TrustBadgeType;
  evidenceType: MapSourceType | null;
  lastVerifiedAt: Date | null;
  officialWebsite: string | null;
  careersUrl: string | null;
  destinationUrl: string | null;
  isCurrentlyHiring: boolean;
}

/**
 * Validate latitude and longitude coordinates.
 */
export function isValidCoordinates(lat: number | null | undefined, lng: number | null | undefined): boolean {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
  if (typeof lat !== "number" || typeof lng !== "number") return false;
  if (isNaN(lat) || isNaN(lng)) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/**
 * Map-specific active job filter.
 * Independent from Find Jobs 30-day freshness rule.
 * An active/open job posted 31, 45, or 90 days ago counts for the map if isActive = true and unexpired.
 */
export function getMapActiveJobWhereClause(): any {
  const now = new Date();
  return {
    isActive: true,
    OR: [
      { expiresAt: null },
      { expiresAt: { gt: now } },
    ],
  };
}

/**
 * Map-specific NCR hiring location filter helper.
 * Determines if a job location qualifies for Delhi NCR map hiring evidence.
 *
 * Rules:
 *   - Delhi, New Delhi, Gurugram, Gurgaon, Noida, Greater Noida, Faridabad, Ghaziabad -> COUNT
 *   - Remote India, India Remote, Remote -> COUNT
 *   - India / IN -> COUNT
 *   - Bengaluru, Bangalore, Mumbai, Hyderabad, Pune, Chennai, etc -> DO NOT COUNT
 *   - Remote US, Remote Europe, Remote UK -> DO NOT COUNT
 *   - null / "" -> DO NOT COUNT
 */
export function isNcrHiringLocation(rawLocation: string | null | undefined): boolean {
  if (!rawLocation) return false;
  const loc = rawLocation.toLowerCase().trim();
  if (!loc) return false;

  // Explicit Non-NCR Indian Cities (DO NOT COUNT)
  const nonNcrCities = [
    "bengaluru", "bangalore", "mumbai", "hyderabad", "pune", "chennai",
    "kolkata", "ahmedabad", "jaipur", "kochi", "coimbatore", "chandigarh", "indore"
  ];
  if (nonNcrCities.some((city) => loc.includes(city))) return false;

  // NCR Cities, Micro-hubs & NCR State Codes (COUNT)
  const ncrKeywords = [
    "delhi", "new delhi", "gurugram", "gurgaon", "noida", "greater noida",
    "faridabad", "ghaziabad", "ncr", "cyber city", "sec 62", "sec 63",
    "hr, in", "up, in", "uttar pradesh", "haryana", "hr", "up"
  ];
  if (ncrKeywords.some((k) => loc === k || loc.includes(k))) return true;

  // Remote India / India Remote / Remote (COUNT)
  if (loc.includes("remote")) {
    const nonIndiaRemote = ["us", "usa", "europe", "uk", "canada", "latam", "apac", "emea", "global"];
    if (nonIndiaRemote.some((r) => loc.includes(r))) return false;
    return true;
  }

  // Generic "India" or "IN" (COUNT if no non-NCR city is specified)
  if (loc === "india" || loc === "in") return true;

  return false;
}

/**
 * Resolve a raw company name to a canonical CompanyMapMetadata record.
 */
export function resolveCompanyIdentity(
  rawCompanyName: string | null | undefined,
  metadataList: (CompanyMapMetadata & { aliases: CompanyMapAlias[] })[]
): ResolvedIdentity | null {
  if (!rawCompanyName) return null;

  const normalized = normalizeCompanyName(rawCompanyName);
  if (!normalized) return null;

  for (const meta of metadataList) {
    const normCanonical = meta.canonicalKey.toLowerCase().replace(/[^a-z0-9]/g, "");
    const normKeyWithSpaces = meta.canonicalKey.toLowerCase().replace(/-/g, " ");
    const normDisplay = normalizeCompanyName(meta.displayName);

    if (
      normalized === normKeyWithSpaces ||
      normalized === normCanonical ||
      normalized === normDisplay
    ) {
      return {
        metadata: meta,
        canonicalKey: meta.canonicalKey,
        displayName: meta.displayName,
        matchedBy: "canonicalKey",
        matchedString: normalized,
      };
    }

    for (const alias of meta.aliases) {
      if (normalized === alias.normalizedAlias) {
        return {
          metadata: meta,
          canonicalKey: meta.canonicalKey,
          displayName: meta.displayName,
          matchedBy: "alias",
          matchedString: alias.normalizedAlias,
        };
      }
    }
  }

  return null;
}

/**
 * Pure deterministic decision engine.
 * Derives final map hiring state, count, and trust badge for a company.
 *
 * Rules:
 *   1. Must have valid coordinates, verified = true, isEnabled = true.
 *   2. Evaluates fresh positive evidence first; priority is a tie-breaker, NOT an override.
 *   3. HTTP 404 / 500 / TIMEOUT errors move status to UNKNOWN, NEVER to NOT_HIRING.
 *   4. activeJobCount is nullable.
 */
export function deriveMapHiringDecision(
  metadata: CompanyMapMetadata,
  sources: CompanyMapSource[],
  derivedOpenAtsJobCount: number = 0
): DerivedHiringDecision {
  if (!metadata.verified || !metadata.isEnabled || !isValidCoordinates(metadata.latitude, metadata.longitude)) {
    return {
      hiringStatus: MapHiringStatus.UNKNOWN,
      activeJobCount: null,
      trustBadge: "UNVERIFIED",
      evidenceType: null,
      lastVerifiedAt: null,
    };
  }

  const enabledSources = sources.filter((s) => s.isEnabled);

  // If no source records exist, fallback to derived Open ATS job count if present
  if (enabledSources.length === 0) {
    if (derivedOpenAtsJobCount > 0) {
      return {
        hiringStatus: MapHiringStatus.HIRING,
        activeJobCount: derivedOpenAtsJobCount,
        trustBadge: "SOURCE_VERIFIED",
        evidenceType: MapSourceType.OPEN_ATS,
        lastVerifiedAt: new Date(),
      };
    }
    return {
      hiringStatus: MapHiringStatus.UNKNOWN,
      activeJobCount: null,
      trustBadge: "UNVERIFIED",
      evidenceType: null,
      lastVerifiedAt: null,
    };
  }

  // Evaluate fresh positive evidence across all sources
  const sorted = [...enabledSources].sort((a, b) => a.priority - b.priority);

  // Check OPEN_ATS sources first
  const openAtsSource = sorted.find((s) => s.sourceType === MapSourceType.OPEN_ATS);
  if (openAtsSource) {
    if (derivedOpenAtsJobCount > 0) {
      return {
        hiringStatus: MapHiringStatus.HIRING,
        activeJobCount: derivedOpenAtsJobCount,
        trustBadge: "SOURCE_VERIFIED",
        evidenceType: MapSourceType.OPEN_ATS,
        lastVerifiedAt: openAtsSource.lastHiringEvidenceAt || openAtsSource.lastSuccessfulCheckAt || new Date(),
      };
    } else if (openAtsSource.sourceHealth === MapSourceHealth.HEALTHY && openAtsSource.hiringStatus === MapHiringStatus.NOT_HIRING) {
      return {
        hiringStatus: MapHiringStatus.NOT_HIRING,
        activeJobCount: 0,
        trustBadge: "SOURCE_VERIFIED",
        evidenceType: MapSourceType.OPEN_ATS,
        lastVerifiedAt: openAtsSource.lastSuccessfulCheckAt,
      };
    }
  }

  // Check OFFICIAL_CAREERS_VERIFIED or MANUAL_CURATION sources
  for (const src of sorted) {
    if (src.hiringStatus === MapHiringStatus.HIRING) {
      const badge: TrustBadgeType =
        src.sourceType === MapSourceType.OFFICIAL_CAREERS_VERIFIED
          ? "CAREERS_VERIFIED"
          : src.sourceType === MapSourceType.MANUAL_CURATION
          ? "CURATED"
          : "SOURCE_VERIFIED";

      return {
        hiringStatus: MapHiringStatus.HIRING,
        activeJobCount: src.activeJobCount ?? null,
        trustBadge: badge,
        evidenceType: src.sourceType,
        lastVerifiedAt: src.lastHiringEvidenceAt || src.lastSuccessfulCheckAt || new Date(),
      };
    }
  }

  // Check explicit NOT_HIRING from healthy sources
  const notHiringSource = sorted.find(
    (s) => s.hiringStatus === MapHiringStatus.NOT_HIRING && s.sourceHealth === MapSourceHealth.HEALTHY
  );
  if (notHiringSource) {
    return {
      hiringStatus: MapHiringStatus.NOT_HIRING,
      activeJobCount: 0,
      trustBadge: notHiringSource.sourceType === "OFFICIAL_CAREERS_VERIFIED" ? "CAREERS_VERIFIED" : "SOURCE_VERIFIED",
      evidenceType: notHiringSource.sourceType,
      lastVerifiedAt: notHiringSource.lastSuccessfulCheckAt,
    };
  }

  // Fallback to UNKNOWN (Handling timeouts/errors safely)
  return {
    hiringStatus: MapHiringStatus.UNKNOWN,
    activeJobCount: null,
    trustBadge: "UNVERIFIED",
    evidenceType: null,
    lastVerifiedAt: null,
  };
}

/**
 * Query eligible hiring companies for the Hiring Map.
 */
export async function getMapCompanies(options?: {
  city?: string;
  region?: string;
}): Promise<MapCompanyResult[]> {
  const whereMetadata: any = {
    isEnabled: true,
    verified: true,
    showOnMap: true,
  };
  if (options?.city && options.city.toLowerCase() !== "all") {
    whereMetadata.city = { contains: options.city, mode: "insensitive" };
  }
  if (options?.region && options.region.toLowerCase() !== "all") {
    whereMetadata.region = { contains: options.region, mode: "insensitive" };
  }

  const metadataRecords = await prisma.companyMapMetadata.findMany({
    where: whereMetadata,
    include: {
      aliases: true,
      sources: {
        where: { isEnabled: true },
        orderBy: { priority: "asc" },
      },
    },
    orderBy: { displayName: "asc" },
  });

  if (metadataRecords.length === 0) return [];

  // Bulk query active jobs using map-specific active clause (Decoupled from 30-day freshness rule)
  const mapActiveJobClause = getMapActiveJobWhereClause();
  const activeJobs = await prisma.job.findMany({
    where: mapActiveJobClause,
    select: { company: true, location: true },
  });

  // Map active NCR job counts to canonical keys applying isNcrHiringLocation filter
  const openAtsJobCounts = new Map<string, number>();
  for (const job of activeJobs) {
    if (!job.company) continue;
    if (!isNcrHiringLocation(job.location)) continue; // Filter for NCR / Remote India location!

    const resolved = resolveCompanyIdentity(job.company, metadataRecords);
    if (resolved) {
      const current = openAtsJobCounts.get(resolved.canonicalKey) || 0;
      openAtsJobCounts.set(resolved.canonicalKey, current + 1);
    }
  }

  // Transform and return map-eligible company location markers
  const results: MapCompanyResult[] = [];

  for (const meta of metadataRecords) {
    if (!isValidCoordinates(meta.latitude, meta.longitude)) continue;

    const openAtsCount = openAtsJobCounts.get(meta.canonicalKey) || 0;
    const decision = deriveMapHiringDecision(meta, meta.sources, openAtsCount);

    const destinationUrl = meta.careersUrl || meta.officialWebsite || null;

    results.push({
      id: meta.id,
      canonicalKey: meta.canonicalKey,
      displayName: meta.displayName,
      city: meta.city,
      region: meta.region,
      country: meta.country,
      latitude: meta.latitude!,
      longitude: meta.longitude!,
      sector: meta.sector,
      fundingStage: meta.fundingStage,
      activeJobsCount: decision.activeJobCount,
      hiringStatus: decision.hiringStatus,
      trustBadge: decision.trustBadge,
      evidenceType: decision.evidenceType,
      lastVerifiedAt: decision.lastVerifiedAt,
      officialWebsite: meta.officialWebsite,
      careersUrl: meta.careersUrl,
      destinationUrl,
      isCurrentlyHiring: decision.hiringStatus === MapHiringStatus.HIRING,
    });
  }

  return results;
}
