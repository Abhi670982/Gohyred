/**
 * Startup Radar — Admin Verified Locations (DB + geocode layer)
 *
 * Implements the ADMIN VERIFIED LOCATION workflow on top of the EXISTING
 * location registry (startup_locations + startup_location_enrichment). No
 * parallel state system is introduced.
 *
 * RESOURCE CONTRACT (must be preserved by any change here):
 *   LIST  → 2 indexed DB queries per page (page + total). ZERO external calls.
 *   SAVE  → ≤1 primary geocoder request (plus Redis geocode-cache lookups),
 *           one small transaction, ZERO or ONE Radar cache invalidation.
 *   All filtering happens in PostgreSQL; nothing is loaded and filtered in JS.
 */

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import type { LocationSource, LocationStatus } from "@prisma/client";
import {
  geocodeHitMatchesAddress,
} from "./address";
import { isWithinDelhiNcr } from "./location-registry";
import { geocodeAddress } from "./geocoder";
import { getCachedGeocode, setCachedGeocode } from "./geocode-cache";
import { selectPrimaryEligibleLocation, syncRadarFlags } from "./location-registry";
import { invalidateStartupRadarCache } from "./cache";
import {
  DEFAULT_PAGE_SIZE,
  MAX_ADDRESS_LENGTH,
  MAX_PAGE_SIZE,
  MAX_SOURCE_URL_LENGTH,
  MIN_SEARCH_LENGTH,
  adminAddressHash,
  deriveQueueStatus,
  isStreetLevelGeocodeCategory,
  manualPinMatchesAddressCity,
  validateAdminAddress,
  validateAdminAddressRelaxed,
  validateManualPin,
  type ValidatedAddress,
} from "./admin-location-validation";
import {
  canOverwriteLocation,
  canonicalizeLocationSource,
  deriveLocationStatus,
  isUsableAddress,
  isUsableCoordinate,
  type LocationStatusType,
} from "./location-status";

// ── Queue listing (cheap, indexed, paginated) ─────────────────────────────

export interface AdminQueueItem {
  startupId: string;
  name: string;
  website: string | null;
  city: string | null;
  /** Human-facing status label derived from enrichment/admin state. */
  statusLabel: string;
  statusTone: "pending" | "retrying" | "exhausted" | "submitted";
  enrichmentStatus: string | null;
  attempts: number;
  lastErrorCategory: string | null;
  createdAt: string;
}

export interface AdminQueuePage {
  items: AdminQueueItem[];
  nextCursor: string | null;
  total: number;
}

/** Sort key for keyset pagination: (createdAt DESC, id DESC). */
type CursorPayload = { c: string; i: string };

/** Exported for unit tests. */
export function encodeCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(JSON.stringify({ c: row.createdAt.toISOString(), i: row.id })).toString("base64url");
}

/** Exported for unit tests. */
export function decodeCursor(raw: string | null): CursorPayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<CursorPayload>;
    if (typeof parsed.c !== "string" || typeof parsed.i !== "string") return null;
    const date = new Date(parsed.c);
    if (Number.isNaN(date.getTime())) return null;
    return { c: parsed.c, i: parsed.i };
  } catch {
    return null;
  }
}

/**
 * PostgreSQL queue filter — the single source of truth for eligibility.
 *
 * A startup is in the queue iff:
 *   - no radar-eligible location exists (no current marker), AND
 *   - no verified MANUAL location exists (nothing admin-approved), AND
 *   - its enrichment row is missing OR adminState != ADMIN_RESOLVED
 *
 * The two NOT EXISTS clauses are index-backed anti-joins over
 * startup_locations(startupId, isRadarEligible) — never a full scan.
 * Exported for unit tests (asserts the filter is relational, not JS-side).
 */
export function buildQueueWhere(search: string | null): Prisma.StartupWhereInput {
  const where: Prisma.StartupWhereInput = {
    AND: [
      { locations: { none: { isRadarEligible: true } } },
      { locations: { none: { source: "MANUAL", verified: true } } },
      {
        OR: [
          { locationEnrichment: { is: null } },
          { locationEnrichment: { adminState: { not: "ADMIN_RESOLVED" } } },
        ],
      },
    ],
  };
  if (search) {
    where.name = { contains: search, mode: "insensitive" };
  }
  return where;
}

import {
  type StartupRadarCategory,
  type CoreStartupCategory,
  type StartupLifecycleState,
  classifyStartupRadarStatus,
  isStartupLive,
  getStartupLifecycleState,
  isStartupSuspicious,
  getCategoryBadge,
} from "./classification";
import { recordStartupHistory } from "./startup-history";
import { computeStartupHiringMap } from "./hiring";

/**
 * Server-side PostgreSQL where builder for Startup Radar category tabs.
 * Enforces pure server-side filtering without client-side dataset dumping.
 */
export function buildCategoryWhere(
  category: StartupRadarCategory = "ALL",
  search: string | null = null
): Prisma.StartupWhereInput {
  const andClauses: Prisma.StartupWhereInput[] = [];

  if (search && search.length >= MIN_SEARCH_LENGTH) {
    andClauses.push({
      OR: [
        { name: { contains: search, mode: "insensitive" } },
        { domain: { contains: search, mode: "insensitive" } },
        { website: { contains: search, mode: "insensitive" } },
        { city: { contains: search, mode: "insensitive" } },
      ],
    });
  }

  const hasCoordsCondition: Prisma.StartupWhereInput = {
    OR: [
      {
        AND: [
          { latitude: { not: null } },
          { longitude: { not: null } },
          { NOT: { AND: [{ latitude: { equals: 0 } }, { longitude: { equals: 0 } }] } },
        ],
      },
      {
        locations: {
          some: {
            latitude: { not: null },
            longitude: { not: null },
            NOT: { AND: [{ latitude: { equals: 0 } }, { longitude: { equals: 0 } }] },
          },
        },
      },
    ],
  };

  const noCoordsCondition: Prisma.StartupWhereInput = {
    AND: [
      {
        NOT: {
          AND: [
            { latitude: { not: null } },
            { longitude: { not: null } },
            { NOT: { AND: [{ latitude: { equals: 0 } }, { longitude: { equals: 0 } }] } },
          ],
        },
      },
      {
        locations: {
          none: {
            latitude: { not: null },
            longitude: { not: null },
            NOT: { AND: [{ latitude: { equals: 0 } }, { longitude: { equals: 0 } }] },
          },
        },
      },
    ],
  };

  const hasWebsiteCondition: Prisma.StartupWhereInput = {
    AND: [
      { website: { not: null } },
      { website: { not: "" } },
    ],
  };

  const noWebsiteCondition: Prisma.StartupWhereInput = {
    OR: [
      { website: null },
      { website: "" },
    ],
  };

  const hiringCondition: Prisma.StartupWhereInput = {
    OR: [
      { dataSource: "crawler" },
      { activeJobCount: { gt: 0 } },
    ],
  };

  const hasVerifiedLocationCondition: Prisma.StartupWhereInput = {
    locations: {
      some: {
        address: { not: null },
        NOT: [
          { address: { equals: "" } },
          { AND: [{ latitude: { equals: 0 } }, { longitude: { equals: 0 } }] },
        ],
        latitude: { not: null },
        longitude: { not: null },
        verified: true,
      },
    },
  };

  switch (category) {
    case "VERIFIED":
      andClauses.push(
        { isDeleted: false },
        hasWebsiteCondition,
        hasCoordsCondition
      );
      break;

    case "UNVERIFIED":
      andClauses.push(
        { isDeleted: false },
        noWebsiteCondition,
        noCoordsCondition
      );
      break;

    case "UNVERIFIED_WEBSITE":
      andClauses.push(
        { isDeleted: false },
        noWebsiteCondition,
        hasCoordsCondition
      );
      break;

    case "MISSING_ADDRESS":
      andClauses.push(
        { isDeleted: false },
        hasWebsiteCondition,
        noCoordsCondition
      );
      break;

    case "HIRING_STARTUPS":
      andClauses.push(
        { isDeleted: false },
        hiringCondition
      );
      break;

    case "HIRING_VERIFIED":
      andClauses.push(
        { isDeleted: false },
        hiringCondition,
        hasVerifiedLocationCondition
      );
      break;

    case "HIRING_UNVERIFIED":
      andClauses.push(
        { isDeleted: false },
        hiringCondition,
        {
          NOT: hasVerifiedLocationCondition,
        }
      );
      break;

    case "SUSPICIOUS":
      andClauses.push(
        { isDeleted: false },
        {
          OR: [
            { isSuspiciousWebsite: true },
            { isSuspiciousLocation: true },
            { needsReviewReason: { not: null } },
          ],
        }
      );
      break;

    case "HISTORY":
      // Lifecycle history includes all records (active + archived/deleted)
      break;

    case "ALL":
    default:
      andClauses.push({ isDeleted: false });
      break;
  }

  if (andClauses.length === 0) {
    return {};
  }
  if (andClauses.length === 1) {
    return andClauses[0];
  }
  return { AND: andClauses };
}

/**
 * Returns exact category counts for all tabs using parallel server-side queries.
 */
export async function getCategoryCounts(
  search: string | null = null
): Promise<Record<StartupRadarCategory, number>> {
  const [
    allCount,
    verifiedCount,
    unverifiedCount,
    hiringStartupsCount,
    hiringVerifiedCount,
    hiringUnverifiedCount,
    unverifiedWebsiteCount,
    missingAddressCount,
    suspiciousCount,
    historyCount,
  ] = await Promise.all([
    prisma.startup.count({ where: buildCategoryWhere("ALL", search) }),
    prisma.startup.count({ where: buildCategoryWhere("VERIFIED", search) }),
    prisma.startup.count({ where: buildCategoryWhere("UNVERIFIED", search) }),
    prisma.startup.count({ where: buildCategoryWhere("HIRING_STARTUPS", search) }),
    prisma.startup.count({ where: buildCategoryWhere("HIRING_VERIFIED", search) }),
    prisma.startup.count({ where: buildCategoryWhere("HIRING_UNVERIFIED", search) }),
    prisma.startup.count({ where: buildCategoryWhere("UNVERIFIED_WEBSITE", search) }),
    prisma.startup.count({ where: buildCategoryWhere("MISSING_ADDRESS", search) }),
    prisma.startup.count({ where: buildCategoryWhere("SUSPICIOUS", search) }),
    prisma.startup.count({ where: buildCategoryWhere("HISTORY", search) }),
  ]);

  return {
    ALL: allCount,
    VERIFIED: verifiedCount,
    UNVERIFIED: unverifiedCount,
    HIRING_STARTUPS: hiringStartupsCount,
    HIRING_VERIFIED: hiringVerifiedCount,
    HIRING_UNVERIFIED: hiringUnverifiedCount,
    UNVERIFIED_WEBSITE: unverifiedWebsiteCount,
    MISSING_ADDRESS: missingAddressCount,
    SUSPICIOUS: suspiciousCount,
    HISTORY: historyCount,
  };
}

export interface HiringDataQualityStats {
  totalHiring: number;
  hiringWithVerifiedLocation: number;
  hiringWithUnverifiedLocation: number;
  hiringWithAddress: number;
  hiringWithCoordinates: number;
  hiringWithBoth: number;
}

/**
 * Computes hiring + location data quality visibility metrics via parallel indexed queries.
 */
export async function getHiringDataQualityStats(
  search: string | null = null
): Promise<HiringDataQualityStats> {
  const hiringWhere = buildCategoryWhere("HIRING_STARTUPS", search);

  const hasVerifiedLocationClause: Prisma.StartupWhereInput = {
    locations: {
      some: {
        address: { not: null },
        NOT: [
          { address: { equals: "" } },
          { AND: [{ latitude: { equals: 0 } }, { longitude: { equals: 0 } }] },
        ],
        latitude: { not: null },
        longitude: { not: null },
        verified: true,
      },
    },
  };

  const hasAddressClause: Prisma.StartupWhereInput = {
    OR: [
      { location: { not: null }, NOT: { location: { equals: "" } } },
      { area: { not: null }, NOT: { area: { equals: "" } } },
      {
        locations: {
          some: {
            address: { not: null },
            NOT: { address: { equals: "" } },
          },
        },
      },
    ],
  };

  const hasCoordsClause: Prisma.StartupWhereInput = {
    OR: [
      {
        AND: [
          { latitude: { not: null } },
          { longitude: { not: null } },
          { NOT: { AND: [{ latitude: { equals: 0 } }, { longitude: { equals: 0 } }] } },
        ],
      },
      {
        locations: {
          some: {
            latitude: { not: null },
            longitude: { not: null },
            NOT: { AND: [{ latitude: { equals: 0 } }, { longitude: { equals: 0 } }] },
          },
        },
      },
    ],
  };

  const hasBothClause: Prisma.StartupWhereInput = {
    OR: [
      {
        AND: [
          { latitude: { not: null } },
          { longitude: { not: null } },
          { NOT: { AND: [{ latitude: { equals: 0 } }, { longitude: { equals: 0 } }] } },
          {
            OR: [
              { location: { not: null }, NOT: { location: { equals: "" } } },
              { area: { not: null }, NOT: { area: { equals: "" } } },
            ],
          },
        ],
      },
      {
        locations: {
          some: {
            address: { not: null },
            NOT: [
              { address: { equals: "" } },
              { AND: [{ latitude: { equals: 0 } }, { longitude: { equals: 0 } }] },
            ],
            latitude: { not: null },
            longitude: { not: null },
          },
        },
      },
    ],
  };

  const [
    totalHiring,
    hiringWithVerifiedLocation,
    hiringWithUnverifiedLocation,
    hiringWithAddress,
    hiringWithCoordinates,
    hiringWithBoth,
  ] = await Promise.all([
    prisma.startup.count({ where: hiringWhere }),
    prisma.startup.count({ where: { AND: [hiringWhere, hasVerifiedLocationClause] } }),
    prisma.startup.count({ where: { AND: [hiringWhere, { NOT: hasVerifiedLocationClause }] } }),
    prisma.startup.count({ where: { AND: [hiringWhere, hasAddressClause] } }),
    prisma.startup.count({ where: { AND: [hiringWhere, hasCoordsClause] } }),
    prisma.startup.count({ where: { AND: [hiringWhere, hasBothClause] } }),
  ]);

  return {
    totalHiring,
    hiringWithVerifiedLocation,
    hiringWithUnverifiedLocation,
    hiringWithAddress,
    hiringWithCoordinates,
    hiringWithBoth,
  };
}

export interface AdminStartupItem {
  id: string;
  name: string;
  slug: string;
  website: string | null;
  domain: string | null;
  city: string | null;
  area: string | null;
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  locationStatus: LocationStatusType;
  locationSource: string | null;
  category: CoreStartupCategory;
  categoryLabel: string;
  categoryBadgeClass: string;
  lifecycleState: StartupLifecycleState;
  hiringRoleCount: number;
  latestHiringRole: string | null;
  jobLocations: string[];
  isLive: boolean;
  isRadarEligible: boolean;
  isSuspicious: boolean;
  isSuspiciousWebsite: boolean;
  isSuspiciousLocation: boolean;
  needsReviewReason: string | null;
  isDeleted: boolean;
  deletedAt: string | null;
  deletedBy: string | null;
  dataSource: string;
  verified: boolean;
  source: string | null;
  lastVerifiedAt: string | null;
  verifiedByAdminEmail: string | null;
  enrichmentStatus: string | null;
  attempts: number;
  lastErrorCategory: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminStartupListPage {
  items: AdminStartupItem[];
  nextCursor: string | null;
  total: number;
  categoryCounts: Record<StartupRadarCategory, number>;
  hiringDataQuality: HiringDataQualityStats;
}

/**
 * List startups for the unified Admin Startup Locations console with category filtering.
 */
export async function listAdminStartupLocations(options: {
  category?: StartupRadarCategory;
  cursor?: string | null;
  pageSize?: number;
  search?: string | null;
}): Promise<AdminStartupListPage> {
  const category = options.category || "ALL";
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(options.pageSize || DEFAULT_PAGE_SIZE)));
  let search = (options.search || "").trim();
  if (search && search.length < MIN_SEARCH_LENGTH) search = "";
  const cursor = decodeCursor(options.cursor || null);

  const where = buildCategoryWhere(category, search || null);

  const effectiveWhere: Prisma.StartupWhereInput = cursor
    ? {
        AND: [
          where,
          {
            OR: [
              { createdAt: { lt: new Date(cursor.c) } },
              { AND: [{ createdAt: { equals: new Date(cursor.c) } }, { id: { lt: cursor.i } }] },
            ],
          },
        ],
      }
    : where;

  const [rows, total, categoryCounts, hiringDataQuality] = await Promise.all([
    prisma.startup.findMany({
      where: effectiveWhere,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: pageSize + 1,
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
        dataSource: true,
        verified: true,
        activeJobCount: true,
        isSuspiciousWebsite: true,
        isSuspiciousLocation: true,
        needsReviewReason: true,
        isDeleted: true,
        deletedAt: true,
        deletedBy: true,
        createdAt: true,
        updatedAt: true,
        locations: {
          select: {
            id: true,
            address: true,
            streetAddress: true,
            city: true,
            latitude: true,
            longitude: true,
            source: true,
            verified: true,
            isPrimary: true,
            isRadarEligible: true,
            verifiedByAdminEmail: true,
            lastVerifiedAt: true,
            precision: true,
          },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
          take: 5,
        },
        locationEnrichment: {
          select: {
            status: true,
            attempts: true,
            lastErrorCategory: true,
            adminState: true,
            lastAttemptAt: true,
            adminResolvedAt: true,
            adminResolvedBy: true,
          },
        },
      },
    }),
    prisma.startup.count({ where }),
    getCategoryCounts(search || null),
    getHiringDataQualityStats(search || null),
  ]);

  const hasMore = rows.length > pageSize;
  const pageRows = hasMore ? rows.slice(0, pageSize) : rows;

  // Single bounded query for all recent active Delhi NCR hiring roles
  const hiringMap = await computeStartupHiringMap(pageRows);

  const items: AdminStartupItem[] = pageRows.map((row) => {
    const primaryLoc =
      row.locations?.find((l) => l.isPrimary) ||
      row.locations?.find((l) => l.latitude != null && l.longitude != null) ||
      row.locations?.[0] ||
      null;

    const lat = primaryLoc?.latitude ?? row.latitude ?? null;
    const lng = primaryLoc?.longitude ?? row.longitude ?? null;
    const rawAddress =
      primaryLoc?.address ??
      primaryLoc?.streetAddress ??
      row.area ??
      row.location ??
      null;

    const coreCat = classifyStartupRadarStatus({
      website: row.website,
      latitude: lat,
      longitude: lng,
      locations: row.locations,
    });

    const badge = getCategoryBadge(coreCat);
    const suspicious = isStartupSuspicious(row);
    const isLive = isStartupLive({
      isDeleted: row.isDeleted,
      latitude: lat,
      longitude: lng,
      locations: row.locations,
      isRadarEligible: primaryLoc?.isRadarEligible ?? false,
    });

    const lifecycleState = getStartupLifecycleState({
      isDeleted: row.isDeleted,
      latitude: lat,
      longitude: lng,
      locations: row.locations,
      isRadarEligible: primaryLoc?.isRadarEligible ?? false,
    });

    const hiring = hiringMap.get(row.id);
    const hiringRoleCount = hiring?.hiringRoleCount ?? row.activeJobCount ?? 0;
    const latestHiringRole = hiring?.hiringRoles[0]?.title ?? null;
    const jobLocations = Array.from(
      new Set(
        (hiring?.hiringRoles || [])
          .map((r) => r.location)
          .filter((l): l is string => typeof l === "string" && l.length > 0)
      )
    );

    const locStatus = deriveLocationStatus({
      address: rawAddress,
      latitude: lat,
      longitude: lng,
      verified: primaryLoc?.verified ?? row.verified,
      precision: primaryLoc?.precision,
    });

    const locSource =
      primaryLoc?.source ??
      (row.verified ? "ADMIN" : row.dataSource === "crawler" ? "GEOCODER" : row.dataSource?.toUpperCase()) ??
      null;

    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      website: row.website || (row.domain ? `https://${row.domain}` : null),
      domain: row.domain,
      city: primaryLoc?.city || row.city,
      area: row.area,
      latitude: lat,
      longitude: lng,
      address: rawAddress,
      locationStatus: locStatus,
      locationSource: locSource,
      category: coreCat,
      categoryLabel: badge.label,
      categoryBadgeClass: badge.badgeClass,
      lifecycleState,
      hiringRoleCount,
      latestHiringRole,
      jobLocations,
      isLive,
      isRadarEligible: primaryLoc?.isRadarEligible ?? false,
      isSuspicious: suspicious,
      isSuspiciousWebsite: Boolean(row.isSuspiciousWebsite),
      isSuspiciousLocation: Boolean(row.isSuspiciousLocation),
      needsReviewReason: row.needsReviewReason,
      isDeleted: Boolean(row.isDeleted),
      deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
      deletedBy: row.deletedBy,
      dataSource: row.dataSource,
      verified: Boolean(row.verified),
      source: locSource,
      lastVerifiedAt: primaryLoc?.lastVerifiedAt
        ? primaryLoc.lastVerifiedAt.toISOString()
        : null,
      verifiedByAdminEmail: primaryLoc?.verifiedByAdminEmail ?? null,
      enrichmentStatus: row.locationEnrichment?.status ?? null,
      attempts: row.locationEnrichment?.attempts ?? 0,
      lastErrorCategory: row.locationEnrichment?.lastErrorCategory ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  });

  const last = pageRows[pageRows.length - 1];
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor(last) : null,
    total,
    categoryCounts,
    hiringDataQuality,
  };
}

/**
 * Legacy queue listing for backwards compatibility.
 */
export async function listStartupsNeedingLocation(options: {
  cursor?: string | null;
  pageSize?: number;
  search?: string | null;
}): Promise<AdminQueuePage> {
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(options.pageSize || DEFAULT_PAGE_SIZE)));
  let search = (options.search || "").trim();
  if (search && search.length < MIN_SEARCH_LENGTH) search = "";
  const cursor = decodeCursor(options.cursor || null);

  const where = buildQueueWhere(search || null);

  const effectiveWhere: Prisma.StartupWhereInput = cursor
    ? {
        AND: [
          where,
          {
            OR: [
              { createdAt: { lt: new Date(cursor.c) } },
              { AND: [{ createdAt: { equals: new Date(cursor.c) } }, { id: { lt: cursor.i } }] },
            ],
          },
        ],
      }
    : where;

  const rows = await prisma.startup.findMany({
    where: effectiveWhere,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: pageSize + 1,
    select: {
      id: true,
      name: true,
      website: true,
      domain: true,
      city: true,
      createdAt: true,
      locationEnrichment: {
        select: { status: true, attempts: true, lastErrorCategory: true, adminState: true },
      },
    },
  });

  const hasMore = rows.length > pageSize;
  const pageRows = hasMore ? rows.slice(0, pageSize) : rows;

  const total = await prisma.startup.count({ where });

  const items: AdminQueueItem[] = pageRows.map((row) => {
    const enrichment = row.locationEnrichment;
    const status = deriveQueueStatus({
      enrichmentStatus: enrichment?.status ?? null,
      adminState: enrichment?.adminState ?? "NONE",
      attempts: enrichment?.attempts ?? 0,
      lastErrorCategory: enrichment?.lastErrorCategory ?? null,
    });
    return {
      startupId: row.id,
      name: row.name,
      website: row.website || row.domain || null,
      city: row.city,
      statusLabel: status.label,
      statusTone: status.tone,
      enrichmentStatus: enrichment?.status ?? null,
      attempts: enrichment?.attempts ?? 0,
      lastErrorCategory: enrichment?.lastErrorCategory ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  });

  const last = pageRows[pageRows.length - 1];
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor(last) : null,
    total,
  };
}

// ── Admin verification (validate → geocode once → verify → store) ─────────

export type AdminVerifyErrorCode =
  | "invalid_startup"
  | "invalid_address"
  | "invalid_coordinates"
  | "missing_coordinates"
  | "geocode_failed"
  | "verification_failed"
  | "not_ncr"
  | "not_india"
  | "pin_address_mismatch";

export interface AdminVerifySuccess {
  ok: true;
  markerChanged: boolean;
  location: {
    id: string;
    address: string;
    city: string | null;
    precision: string;
    latitude: number;
    longitude: number;
    source: LocationSource;
    locationSource: string;
    locationStatus: string;
    isPrimary: boolean;
    isRadarEligible: boolean;
  };
  message: string;
}

export interface AdminVerifyInput {
  rawAddress: string;
  /** Optional evidence URL (metadata only — never fetched, never trusted). */
  sourceUrl?: string | null;
  /**
   * Manual pin mode: admin-selected exact office coordinates. When present
   * the geocoder is NOT called (0 external calls) and these coordinates are
   * saved exactly as selected after strict server-side validation.
   */
  manualPin?: { latitude: number; longitude: number } | null;
  locationSource?: LocationSource | string | null;
  locationStatus?: LocationStatus | string | null;
}

export interface AdminVerifyFailure {
  ok: false;
  code: AdminVerifyErrorCode;
  message: string;
}

export type AdminVerifyResult = AdminVerifySuccess | AdminVerifyFailure;

export interface AdminVerifyContext {
  adminId: string;
  adminEmail: string;
}

/** One primary geocoder request maximum per submission (hard requirement). */
const MAX_GEOCODE_CALLS_PER_SUBMISSION = 1;

/**
 * Verify + store an admin-provided physical location for a startup.
 *
 * TWO MODES (the frontend is never trusted in either):
 *   A. Geocoded — address only: geocode ONCE (cache-first), strict gates.
 *   B. Manual pin — address + admin-selected coordinates: the geocoder is
 *      NOT called (0 external calls); coordinates are validated server-side
 *      (finite, in-range, not 0,0) and saved exactly as selected.
 *      No jitter, no centroids, no inference.
 *
 * Flow (all server-side):
 *   1. validate startup + address input (reject vague/insufficient input)
 *   2. idempotency pre-check: identical verified address → no-op success
 *   3. resolve coordinates (geocode-once OR validated manual pin)
 *   4. strict verification: India, NCR bounds, (+ geocoder-only gates:
 *      hit corroboration, street-level category)
 *   5. store in ONE small transaction (location upsert + enrichment update)
 *   6. recompute Radar flags deterministically (concurrency-safe primary)
 *   7. invalidate the Radar cache EXACTLY ONCE when the marker set changed
 *
 * Failure at any verification step → NO marker, NO cache invalidation, the
 * company stays in the queue, and the admin gets a specific reason.
 */
export async function verifyAndStoreAdminLocation(
  startupId: string,
  input: AdminVerifyInput,
  ctx: AdminVerifyContext
): Promise<AdminVerifyResult> {
  const rawAddress = input?.rawAddress;
  // ── 1. Input validation ─────────────────────────────────────────────
  if (!startupId || typeof startupId !== "string") {
    return { ok: false, code: "invalid_startup", message: "Startup id is required." };
  }
  if (typeof rawAddress !== "string" || rawAddress.length > MAX_ADDRESS_LENGTH + 1) {
    return { ok: false, code: "invalid_address", message: "Invalid address payload." };
  }
  // Evidence URL: metadata only — never fetched, never trusted. Size-capped
  // and scheme-checked so it can never become an SSRF vector.
  let sourceUrl: string | null = null;
  if (typeof input.sourceUrl === "string" && input.sourceUrl.trim()) {
    const trimmed = input.sourceUrl.trim();
    if (trimmed.length > MAX_SOURCE_URL_LENGTH) {
      return { ok: false, code: "invalid_address", message: `Verification source URL is too long (max ${MAX_SOURCE_URL_LENGTH} characters).` };
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      return { ok: false, code: "invalid_address", message: "Verification source must be an http(s) URL." };
    }
    sourceUrl = trimmed;
  }

  const startup = await prisma.startup.findUnique({
    where: { id: startupId },
    select: { id: true, name: true, city: true, dataSource: true, latitude: true, longitude: true },
  });
  if (!startup) {
    return { ok: false, code: "invalid_startup", message: "Startup not found." };
  }

  const validation = input.manualPin
    // Manual-pin mode: the address is a display label only — relax all
    // street-evidence and NCR-city requirements. The pin coordinates are
    // the authoritative location.
    ? validateAdminAddressRelaxed(rawAddress)
    // Geocode mode: keep the full quality gate so the geocoder gets a
    // proper street-level address to work with.
    : validateAdminAddress(rawAddress);
  if (!validation.ok) {
    return { ok: false, code: "invalid_address", message: validation.reason };
  }
  const address = validation;

  // ── 2. Idempotency pre-check (no geocoder call, no invalidation) ────
  const hash = adminAddressHash(address.fullAddress);
  const existingIdentical = await prisma.startupLocation.findUnique({
    where: { startupId_addressHash: { startupId, addressHash: hash } },
    select: { id: true, latitude: true, longitude: true, isRadarEligible: true, verified: true, source: true, locationStatus: true },
  });
  if (
    existingIdentical &&
    existingIdentical.verified &&
    existingIdentical.latitude != null &&
    existingIdentical.longitude != null &&
    !(existingIdentical.latitude === 0 && existingIdentical.longitude === 0)
  ) {
    // Already verified with this exact address → nothing to do. Zero geocoder
    // calls, zero cache invalidations, zero new rows.
    return {
      ok: true,
      markerChanged: false,
      location: {
        id: existingIdentical.id,
        address: address.fullAddress,
        city: address.city,
        precision: address.precision,
        latitude: existingIdentical.latitude,
        longitude: existingIdentical.longitude,
        source: existingIdentical.source,
        locationSource: String(existingIdentical.source),
        locationStatus: String(existingIdentical.locationStatus || "VERIFIED"),
        isPrimary: existingIdentical.isRadarEligible,
        isRadarEligible: existingIdentical.isRadarEligible,
      },
      message: "This address was already verified for this company — nothing changed.",
    };
  }

  // ── 3. Resolve coordinates (geocode-once OR validated manual pin) ──
  let coordinates: Coordinates & { displayName: string | null; category: string | null };
  let precision = address.precision;

  if (input.manualPin) {
    // MODE B: manual pin — ZERO external calls. Validate server-side; the
    // admin's exact coordinates are saved as-is (never jittered/shifted).
    const pin = validateManualPin(input.manualPin.latitude, input.manualPin.longitude);
    if (!pin.ok) {
      return { ok: false, code: pin.code, message: pin.message };
    }
    coordinates = { latitude: pin.latitude, longitude: pin.longitude, displayName: null, category: null };
    // The admin verified the exact office on a map — strongest precision.
    precision = "EXACT_ADDRESS";
  } else {
    // MODE A: geocode exactly once (cache-first shared resolver). The
    // resolver reuses the Redis geocode cache: a previously geocoded
    // address costs ZERO external calls; a new address costs exactly ONE.
    const resolved = await resolveAdminCoordinates(address.fullAddress);
    if (!resolved) {
      // A geocoder miss is NOT an invalid address. Offer the manual-pin
      // fallback instead of rejecting the company.
      return {
        ok: false,
        code: "geocode_failed",
        message: "Address could not be automatically mapped. You can verify the office and place the marker manually.",
      };
    }
    if (resolved.latitude === 0 && resolved.longitude === 0) {
      return {
        ok: false,
        code: "verification_failed",
        message: "Geocoder returned 0,0 which is not a valid business location.",
      };
    }
    coordinates = resolved;
  }

  // ── 4. Strict verification ────────────────────────────────────────────
  if (!input.manualPin) {
    const verification = verifyAdminGeocodeResult(address, coordinates);
    if (!verification.ok) {
      return { ok: false, code: verification.code, message: verification.message };
    }
  }

  // ── 5. Store in ONE small transaction ───────────────────────────────
  const now = new Date();
  const manualPinEligible = Boolean(input.manualPin);
  const resolvedSource = input.locationSource
    ? canonicalizeLocationSource(input.locationSource)
    : input.manualPin
    ? ("ADMIN" as LocationSource)
    : ("MANUAL" as LocationSource);

  const resolvedStatus = deriveLocationStatus({
    address: address.fullAddress,
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    verified: true,
    locationStatus: input.locationStatus,
  });

  const stored = await prisma.$transaction(async (tx) => {
    const location = await tx.startupLocation.upsert({
      where: { startupId_addressHash: { startupId, addressHash: hash } },
      create: {
        startupId,
        address: address.fullAddress,
        streetAddress: address.fullAddress,
        city: address.city,
        region: null,
        postalCode: address.postalCode,
        country: "India",
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
        locationStatus: resolvedStatus as LocationStatus,
        source: resolvedSource,
        sourceUrl,
        precision,
        confidence: 0.95,
        verified: true,
        isPrimary: false, // recomputed by syncRadarFlags below
        isRadarEligible: manualPinEligible, // true for admin pin; false for geocode (syncRadarFlags corrects)
        geocodeError: input.manualPin ? "Admin-placed pin (manual verification)." : null,
        addressHash: hash,
        verifiedByAdminId: ctx.adminId,
        verifiedByAdminEmail: ctx.adminEmail,
        lastVerifiedAt: now,
        firstSeenAt: now,
      },
      update: {
        address: address.fullAddress,
        streetAddress: address.fullAddress,
        city: address.city,
        postalCode: address.postalCode,
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
        locationStatus: resolvedStatus as LocationStatus,
        source: resolvedSource,
        sourceUrl,
        precision,
        confidence: 0.95,
        verified: true,
        isRadarEligible: manualPinEligible,
        geocodeError: input.manualPin ? "Admin-placed pin (manual verification)." : null,
        verifiedByAdminId: ctx.adminId,
        verifiedByAdminEmail: ctx.adminEmail,
        lastVerifiedAt: now,
      },
    });

    await tx.startupLocationEnrichment.upsert({
      where: { startupId },
      create: {
        id: `enrichment-${startupId}`,
        startupId,
        status: "SUCCEEDED",
        adminState: "ADMIN_RESOLVED",
        adminResolvedAt: now,
        adminResolvedBy: ctx.adminEmail,
        locationsFound: 1,
        locationsRadarEligible: 0,
      },
      update: {
        adminState: "ADMIN_RESOLVED",
        adminResolvedAt: now,
        adminResolvedBy: ctx.adminEmail,
        status: "SUCCEEDED",
        nextAttemptAt: null,
        lastError: null,
        lastErrorCategory: null,
        cooldownReason: null,
      },
    });

    await tx.startup.update({
      where: { id: startupId },
      data: {
        verified: true,
      },
    });

    return location;
  });

  // ── 6. Recompute Radar flags (deterministic primary selection) ──────
  const flags = await syncRadarFlags(startupId);
  const markerChanged = manualPinEligible ? true : flags.eligible > 0;

  // Keep the enrichment counters consistent with the registry.
  await prisma.startupLocationEnrichment
    .update({ where: { startupId }, data: { locationsRadarEligible: flags.eligible } })
    .catch(() => {});

  // Crawler startups must not keep legacy centroid coordinates
  if (startup.dataSource === "crawler" && (startup.latitude != null || startup.longitude != null)) {
    await prisma.startup.update({
      where: { id: startupId },
      data: { latitude: null, longitude: null },
    });
  }

  // ── 7. Invalidate the Radar cache EXACTLY ONCE, only on real change ─
  if (markerChanged) {
    try {
      await invalidateStartupRadarCache();
    } catch (err: any) {
      console.warn("[Admin Location] Radar cache invalidation failed:", err?.message || err);
    }
  }

  // ── 8. Record immutable Startup History event ──────────────────────
  await recordStartupHistory({
    startupId,
    startupName: startup.name,
    eventType: "STARTUP_LOCATION_UPDATED",
    previousState: null,
    newState: "ADMIN_RESOLVED",
    details: `Admin resolved physical location: ${address.fullAddress} (${coordinates.latitude.toFixed(6)}, ${coordinates.longitude.toFixed(6)}) [Status: ${resolvedStatus}, Source: ${resolvedSource}]`,
    metadata: {
      address: address.fullAddress,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      source: resolvedSource,
      locationStatus: resolvedStatus,
      markerChanged,
    },
    adminId: ctx.adminId,
    adminEmail: ctx.adminEmail,
  });

  return {
    ok: true,
    markerChanged,
    location: {
      id: stored.id,
      address: stored.address || address.fullAddress,
      city: stored.city,
      precision: stored.precision,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      source: stored.source,
      locationSource: String(stored.source),
      locationStatus: resolvedStatus,
      isPrimary: flags.primary?.id === stored.id,
      isRadarEligible: true,
    },
    message: markerChanged
      ? input.manualPin
        ? "Admin-verified location saved — the marker is live on Startup Radar."
        : "Location verified — the marker is live on Startup Radar."
      : "Location stored but it is not currently Radar-eligible.",
  };
}

/**
 * Transitions a startup to LIVE status on Startup Radar.
 * Requires valid physical coordinates located within Delhi NCR.
 */
export async function makeStartupLiveAdmin(
  startupId: string,
  ctx: AdminVerifyContext
): Promise<{ ok: boolean; message: string }> {
  const startup = await prisma.startup.findUnique({
    where: { id: startupId },
    include: {
      locations: true,
    },
  });

  if (!startup) {
    return { ok: false, message: "Startup not found." };
  }

  const validLocations = startup.locations.filter(
    (l) => l.latitude != null && l.longitude != null && !(l.latitude === 0 && l.longitude === 0) && isWithinDelhiNcr(l.latitude, l.longitude)
  );

  const primaryLoc = selectPrimaryEligibleLocation(
    validLocations.length > 0 ? validLocations.map(l => ({ ...l, isRadarEligible: true })) : [],
    startup.city
  );

  const lat = primaryLoc?.latitude ?? startup.latitude;
  const lng = primaryLoc?.longitude ?? startup.longitude;

  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
    return {
      ok: false,
      message: "Cannot make startup live: A valid physical location with coordinates is required.",
    };
  }

  if (!isWithinDelhiNcr(lat, lng)) {
    return {
      ok: false,
      message: "Cannot make startup live: Location coordinates must be within Delhi NCR bounds.",
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.startup.update({
      where: { id: startupId },
      data: {
        isDeleted: false,
        verified: true,
      },
    });

    if (primaryLoc) {
      const isManualOrAdmin = primaryLoc.source === "MANUAL" || primaryLoc.source === "ADMIN";

      // Ensure other locations for this startup are not marked primary
      await tx.startupLocation.updateMany({
        where: { startupId, id: { not: primaryLoc.id } },
        data: { isPrimary: false },
      });

      await tx.startupLocation.update({
        where: { id: primaryLoc.id },
        data: {
          verified: true,
          isRadarEligible: true,
          isPrimary: true,
          precision: "EXACT_ADDRESS",
          locationStatus: "VERIFIED",
          source: isManualOrAdmin ? primaryLoc.source : "ADMIN",
        },
      });
    }

    await tx.startupLocationEnrichment.upsert({
      where: { startupId },
      create: {
        id: `enrichment-${startupId}`,
        startupId,
        status: "SUCCEEDED",
        adminState: "ADMIN_RESOLVED",
        adminResolvedAt: new Date(),
        adminResolvedBy: ctx.adminEmail,
        locationsFound: 1,
        locationsRadarEligible: 1,
      },
      update: {
        adminState: "ADMIN_RESOLVED",
        adminResolvedAt: new Date(),
        adminResolvedBy: ctx.adminEmail,
        status: "SUCCEEDED",
      },
    });
  });

  await syncRadarFlags(startupId);
  await invalidateStartupRadarCache().catch(() => {});

  await recordStartupHistory({
    startupId,
    startupName: startup.name,
    eventType: "STARTUP_MADE_LIVE",
    previousState: "PENDING_REVIEW",
    newState: "LIVE",
    details: "Startup approved and published to live Startup Radar map.",
    adminId: ctx.adminId,
    adminEmail: ctx.adminEmail,
  });

  return { ok: true, message: "Startup is now LIVE on Startup Radar." };
}

/**
 * Removes (soft deactivates) a startup from Startup Radar.
 */
export async function removeStartupAdmin(
  startupId: string,
  reason: string | null,
  ctx: AdminVerifyContext
): Promise<{ ok: boolean; message: string }> {
  const startup = await prisma.startup.findUnique({
    where: { id: startupId },
  });

  if (!startup) {
    return { ok: false, message: "Startup not found." };
  }

  await prisma.startup.update({
    where: { id: startupId },
    data: {
      isDeleted: true,
      deletedAt: new Date(),
      deletedBy: ctx.adminEmail,
      rejectionReason: reason || "Removed by administrator",
    },
  });

  await invalidateStartupRadarCache().catch(() => {});

  await recordStartupHistory({
    startupId,
    startupName: startup.name,
    eventType: "STARTUP_REMOVED",
    previousState: startup.verified ? "LIVE" : "PENDING_REVIEW",
    newState: "REMOVED",
    details: reason ? `Removed: ${reason}` : "Removed from Startup Radar by admin.",
    metadata: { reason },
    adminId: ctx.adminId,
    adminEmail: ctx.adminEmail,
  });

  return { ok: true, message: "Startup has been removed." };
}

/**
 * Restores a previously removed startup to Startup Radar.
 */
export async function restoreStartupAdmin(
  startupId: string,
  ctx: AdminVerifyContext
): Promise<{ ok: boolean; message: string }> {
  const startup = await prisma.startup.findUnique({
    where: { id: startupId },
    include: { locations: true },
  });

  if (!startup) {
    return { ok: false, message: "Startup not found." };
  }

  await prisma.startup.update({
    where: { id: startupId },
    data: {
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
      rejectionReason: null,
    },
  });

  await syncRadarFlags(startupId);
  await invalidateStartupRadarCache().catch(() => {});

  const newState = isStartupLive(startup) ? "LIVE" : "PENDING_REVIEW";

  await recordStartupHistory({
    startupId,
    startupName: startup.name,
    eventType: "STARTUP_RESTORED",
    previousState: "REMOVED",
    newState,
    details: "Startup restored from removed archive by admin.",
    adminId: ctx.adminId,
    adminEmail: ctx.adminEmail,
  });

  return { ok: true, message: "Startup has been restored." };
}

// ── Geocode + verification internals ──────────────────────────────────────

interface Coordinates {
  latitude: number;
  longitude: number;
}

/**
 * Geocode ONE address with the shared bounded resolver. Mirrors
 * resolveAddressCoordinates() but returns the display name so the admin flow
 * can run its strict verification, and never writes a rejected hit to cache.
 * At most ONE geocoder request per submission (the Redis cache absorbs
 * identical retries).
 */
async function resolveAdminCoordinates(fullAddress: string): Promise<(Coordinates & { displayName: string | null; category: string | null }) | null> {
  const cached = await getCachedGeocode(fullAddress);
  if (cached && cached.latitude != null && cached.longitude != null) {
    return { latitude: cached.latitude, longitude: cached.longitude, displayName: cached.displayName, category: cached.category };
  }
  const result = await geocodeAddress(fullAddress);
  if (!result) return null;
  if (!geocodeHitMatchesAddress(result.displayName, fullAddress)) {
    return null; // wrong-place hit → rejected, NOT cached
  }
  await setCachedGeocode(fullAddress, {
    latitude: result.latitude,
    longitude: result.longitude,
    displayName: result.displayName,
    category: result.category,
  });
  return { latitude: result.latitude, longitude: result.longitude, displayName: result.displayName, category: result.category };
}

type VerificationStep =
  | { ok: true }
  | { ok: false; code: "verification_failed" | "not_ncr" | "not_india"; message: string };

/**
 * Strict verification of a geocoder hit for admin submission. Order matters:
 * coordinate sanity → hit corroboration (already applied in the resolver) →
 * street-level category → India → NCR bounds.
 */
function verifyAdminGeocodeResult(address: ValidatedAddress, hit: Coordinates & { displayName: string | null; category: string | null }): VerificationStep {
  const { latitude, longitude } = hit;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return { ok: false, code: "verification_failed", message: "Location could not be verified — the geocoder returned invalid coordinates." };
  }
  if (!isStreetLevelGeocodeCategory(hit.category)) {
    return { ok: false, code: "verification_failed", message: "Location could not be verified — the result is an area-level match, not a specific address. Please provide a more specific address." };
  }
  // India gate: the geocoder queries with countrycodes=in, and the hit's
  // display name must still name India (defense for cached/legacy entries).
  if (!hit.displayName || !/\bindia\b/i.test(hit.displayName)) {
    return { ok: false, code: "not_india", message: "Location could not be verified — the resolved point is outside India. Startup Radar covers Delhi NCR (India) only." };
  }
  if (!isWithinDelhiNcr(latitude, longitude)) {
    return { ok: false, code: "not_ncr", message: "Location could not be verified — the resolved point is outside Delhi NCR. Startup Radar covers Delhi NCR only." };
  }
  return { ok: true };
}
