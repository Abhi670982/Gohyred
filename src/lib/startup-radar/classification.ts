/**
 * Startup Radar — Centralized Category Classification & Status Rules
 *
 * Defines the 7 official Startup Radar Admin categories in exact order:
 * 1. ALL
 * 2. VERIFIED
 * 3. UNVERIFIED
 * 4. UNVERIFIED WEBSITE
 * 5. MISSING ADDRESS
 * 6. SUSPICIOUS
 * 7. HISTORY
 *
 * Core Definitions:
 * - Valid coordinates = finite latitude [-90, 90] AND finite longitude [-180, 180]. (Office address is optional metadata).
 * - VERIFIED = website exists AND valid coordinates exist.
 * - UNVERIFIED = website missing AND valid coordinates missing.
 * - UNVERIFIED WEBSITE = website missing AND valid coordinates exist.
 * - MISSING ADDRESS = website exists AND valid coordinates missing.
 *
 * Live Status:
 * - LIVE = !isDeleted AND isRadarEligible === true AND has valid coordinates.
 * - OFFLINE = isDeleted OR !isRadarEligible OR missing coordinates.
 *
 * NOTE: Classification (data quality state) is distinct from Live Status (public map visibility).
 */

export const STARTUP_RADAR_CATEGORIES = [
  "ALL",
  "VERIFIED",
  "UNVERIFIED",
  "HIRING_STARTUPS",
  "HIRING_VERIFIED",
  "HIRING_UNVERIFIED",
  "UNVERIFIED_WEBSITE",
  "MISSING_ADDRESS",
  "SUSPICIOUS",
  "HISTORY",
] as const;

export type StartupRadarCategory = (typeof STARTUP_RADAR_CATEGORIES)[number];

export type CoreStartupCategory =
  | "VERIFIED"
  | "UNVERIFIED"
  | "UNVERIFIED_WEBSITE"
  | "MISSING_ADDRESS";

export type StartupLifecycleState = "PENDING_REVIEW" | "LIVE" | "REMOVED";

export interface CategoryTabConfig {
  id: StartupRadarCategory;
  label: string;
  description: string;
}

export const CATEGORY_TABS: CategoryTabConfig[] = [
  { id: "ALL", label: "ALL", description: "All active startups in the database" },
  { id: "VERIFIED", label: "VERIFIED", description: "Startups with both website and verified coordinates" },
  { id: "UNVERIFIED", label: "UNVERIFIED", description: "Startups missing both website and coordinates" },
  { id: "HIRING_STARTUPS", label: "HIRING", description: "Startups currently hiring based on active job signals" },
  { id: "HIRING_VERIFIED", label: "HIRING + VERIFIED", description: "Hiring startups with verified real-world physical location and coordinates" },
  { id: "HIRING_UNVERIFIED", label: "HIRING + UNVERIFIED", description: "Hiring startups without verified physical location" },
  { id: "UNVERIFIED_WEBSITE", label: "UNVERIFIED WEBSITE", description: "Startups with verified coordinates but missing website" },
  { id: "MISSING_ADDRESS", label: "MISSING ADDRESS", description: "Startups with website but missing physical map coordinates" },
  { id: "SUSPICIOUS", label: "SUSPICIOUS", description: "Startups flagged for suspicious websites, domains, or coordinates" },
  { id: "HISTORY", label: "HISTORY", description: "Lifecycle history, verified audits, and archived/deleted startups" },
];

export interface StartupClassificationInput {
  website?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  locations?: Array<{
    latitude?: number | null;
    longitude?: number | null;
    isRadarEligible?: boolean | null;
    verified?: boolean | null;
  }> | null;
  isDeleted?: boolean | null;
  isSuspiciousWebsite?: boolean | null;
  isSuspiciousLocation?: boolean | null;
  needsReviewReason?: string | null;
}

/**
 * Checks if a numeric coordinate pair is finite and within geographic limits.
 * Explicitly rejects (0, 0) as a valid business location.
 */
export function isValidCoordinatePair(lat: unknown, lng: unknown): boolean {
  if (lat == null || lng == null) return false;
  const nLat = typeof lat === "number" ? lat : Number(lat);
  const nLng = typeof lng === "number" ? lng : Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
  if (nLat < -90 || nLat > 90) return false;
  if (nLng < -180 || nLng > 180) return false;
  // Reject (0,0) null-island as a business location
  if (nLat === 0 && nLng === 0) return false;
  return true;
}

/**
 * Resolves whether the startup has a valid coordinate pair on itself or on any associated location.
 */
export function hasValidCoordinates(startup: StartupClassificationInput): boolean {
  if (isValidCoordinatePair(startup.latitude, startup.longitude)) {
    return true;
  }
  if (Array.isArray(startup.locations)) {
    return startup.locations.some((loc) => isValidCoordinatePair(loc.latitude, loc.longitude));
  }
  return false;
}

/**
 * Checks if a startup has a non-empty website URL.
 */
export function hasValidWebsite(startup: StartupClassificationInput): boolean {
  return typeof startup.website === "string" && startup.website.trim().length > 0;
}

/**
 * Centralized classifier for the 4 core mutually exclusive data quality categories.
 *
 * Truth Table:
 * - website + coords       => VERIFIED
 * - no website + no coords => UNVERIFIED
 * - no website + coords    => UNVERIFIED_WEBSITE
 * - website + no coords    => MISSING_ADDRESS
 */
export function classifyStartupRadarStatus(startup: StartupClassificationInput): CoreStartupCategory {
  const website = hasValidWebsite(startup);
  const coords = hasValidCoordinates(startup);

  if (website && coords) {
    return "VERIFIED";
  }
  if (!website && coords) {
    return "UNVERIFIED_WEBSITE";
  }
  if (website && !coords) {
    return "MISSING_ADDRESS";
  }
  return "UNVERIFIED";
}

/**
 * Returns whether the startup is flagged as suspicious.
 */
export function isStartupSuspicious(startup: StartupClassificationInput): boolean {
  return (
    Boolean(startup.isSuspiciousWebsite) ||
    Boolean(startup.isSuspiciousLocation) ||
    Boolean(startup.needsReviewReason && startup.needsReviewReason.trim().length > 0)
  );
}

/**
 * Determines whether a startup is currently LIVE on the public Startup Radar map.
 * Requires: not deleted, valid coordinates, and radar eligibility.
 */
export function isStartupLive(
  startup: StartupClassificationInput & { isRadarEligible?: boolean | null }
): boolean {
  if (startup.isDeleted) return false;
  const coords = hasValidCoordinates(startup);
  if (!coords) return false;

  if (startup.isRadarEligible === true) return true;
  if (Array.isArray(startup.locations)) {
    return startup.locations.some((l) => l.isRadarEligible === true && isValidCoordinatePair(l.latitude, l.longitude));
  }
  return false;
}

/**
 * Returns the 3-state admin lifecycle status:
 * - REMOVED: soft deleted by admin
 * - LIVE: verified, eligible, and has valid map coordinates
 * - PENDING_REVIEW: unverified or missing required coordinates
 */
export function getStartupLifecycleState(
  startup: StartupClassificationInput & { isRadarEligible?: boolean | null }
): StartupLifecycleState {
  if (startup.isDeleted) return "REMOVED";
  if (isStartupLive(startup)) return "LIVE";
  return "PENDING_REVIEW";
}

export function getCategoryBadge(category: CoreStartupCategory): {
  label: string;
  badgeClass: string;
} {
  switch (category) {
    case "VERIFIED":
      return {
        label: "VERIFIED",
        badgeClass: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
      };
    case "UNVERIFIED_WEBSITE":
      return {
        label: "UNVERIFIED WEBSITE",
        badgeClass: "bg-blue-500/10 text-blue-400 border-blue-500/30",
      };
    case "MISSING_ADDRESS":
      return {
        label: "MISSING ADDRESS",
        badgeClass: "bg-amber-500/10 text-amber-400 border-amber-500/30",
      };
    case "UNVERIFIED":
    default:
      return {
        label: "UNVERIFIED",
        badgeClass: "bg-zinc-500/10 text-zinc-400 border-zinc-500/30",
      };
  }
}
