/**
 * Startup Radar — Company Location Registry
 *
 * Company-level physical locations + the per-company enrichment state machine.
 *
 * CORE INVARIANTS
 *   1. A Startup's Radar marker comes ONLY from a StartupLocation row with
 *      isRadarEligible = true (verified, street-level precision, geocoded,
 *      inside Delhi NCR). Job/city text is a discovery SIGNAL — it is never
 *      geocoded and never becomes a coordinate.
 *   2. Coordinates are geocoded from the FULL street address only (address.ts),
 *      cached in Redis keyed by the normalized address.
 *   3. Enrichment is a bounded, resumable state machine:
 *        PENDING → RUNNING → SUCCEEDED | FAILED (cooldown → retry)
 *      Failed attempts are exponential-backoff gated; crashed RUNNING rows
 *      (silent for RUNNING_STALE_MS) are reclaimed.
 *   4. Write paths are bounded: batch reads, upserts, no N+1.
 */

import { prisma } from "@/lib/prisma";
import type { EnrichmentStatus, LocationPrecision, LocationSource, StartupLocation } from "@prisma/client";
import { REGIONS } from "./constants";
import {
  buildFullAddress,
  canonicalNcrCity,
  classifyLocationPrecision,
  extractPostalCode,
  geocodeHitMatchesAddress,
  isIndiaCountry,
  isRadarEligiblePrecision,
  normalizeAddressForKey,
  prettyCity,
} from "./address";
import { geocodeAddress } from "./geocoder";
import { getCachedGeocode, setCachedGeocode } from "./geocode-cache";
import { AUTO_ENRICHMENT_MAX_ATTEMPTS } from "./admin-location-validation";
import { geocodeAddressIndia } from "./india-geocoder";
import { canOverwriteLocation, deriveLocationStatus, LOCATION_SOURCE_PRIORITY } from "./location-status";

// ── Tuning ────────────────────────────────────────────────────────────────

/** A claimed-but-silent RUNNING row older than this is considered crashed. */
export const RUNNING_STALE_MS = 60 * 60 * 1000;

/** Minimum cooldown for any failed enrichment attempt (enforces at least 6 hours). */
export const MIN_COOLDOWN_MS = 6 * 60 * 60 * 1000;
/** Base cooldown for a failed enrichment attempt (doubles per attempt). */
export const COOLDOWN_BASE_MS = 6 * 60 * 60 * 1000;
export const COOLDOWN_MAX_MS = 24 * 60 * 60 * 1000;

export function cooldownMsForAttempt(attempts: number): number {
  if (attempts <= 0) return MIN_COOLDOWN_MS;
  const calculated = COOLDOWN_BASE_MS * Math.pow(2, attempts - 1);
  return Math.max(MIN_COOLDOWN_MS, Math.min(COOLDOWN_MAX_MS, calculated));
}

// ── Public types ──────────────────────────────────────────────────────────

/** Raw discovered office evidence (from website discovery or manual input). */
export interface DiscoveredOffice {
  streetAddress?: string | null;
  /** Additional locality/area line when present (e.g. "DLF Phase 2"). */
  address?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
  source: LocationSource;
  sourceUrl?: string | null;
}

export interface EnrichmentCandidate {
  startupId: string;
  name: string;
  city: string | null;
  /** Stored official website, when previously discovered. */
  website: string | null;
  /** The company's own job posting URLs (applyUrl) — official-domain evidence. */
  careerSiteUrls: string[];
  /** Existing address or area string from Startup.area if present. */
  area?: string | null;
  /** Existing location string from Startup.location if present. */
  location?: string | null;
}

export interface EnrichmentSummary {
  locationsStored: number;
  radarEligible: number;
  markerChanged: boolean;
}

// ── NCR geometry (single source: constants.ts REGIONS["Delhi NCR"]) ──────

export function isWithinDelhiNcr(latitude: number | null, longitude: number | null): boolean {
  if (latitude == null || longitude == null) return false;
  const [south, west, north, east] = REGIONS["Delhi NCR"].bounds;
  return latitude >= south && latitude <= north && longitude >= west && longitude <= east;
}

// ── Enrichment state machine ──────────────────────────────────────────────

/** Deterministic ID so re-enqueues converge on one row per startup. */
function enrichmentId(startupId: string): string {
  return `enrichment-${startupId}`;
}

/**
 * Register companies for location enrichment. Called from the crawl path
 * after a NEW startup is created. Rows that already reached SUCCEEDED are
 * left untouched (existing verified location is reused).
 *
 * @returns ids that are new or still pending.
 */
export async function ensurePendingEnrichment(startupIds: string[]): Promise<string[]> {
  const unique = Array.from(new Set(startupIds.filter(Boolean)));
  if (unique.length === 0) return [];

  const existing = await prisma.startupLocationEnrichment.findMany({
    where: { startupId: { in: unique } },
    select: { startupId: true, status: true, adminState: true },
  });
  // Companies that already succeeded OR were admin-resolved must never be
  // re-registered: a manually verified location permanently stops automatic
  // location discovery for that company (enforced server-side here).
  const done = new Set(
    existing
      .filter((e) => e.status === "SUCCEEDED" || e.adminState === "ADMIN_RESOLVED")
      .map((e) => e.startupId)
  );
  // Defense in depth: a company that already has a verified MANUAL location
  // or any radar-eligible location needs no enrichment work, even if it has
  // no enrichment row (legacy/imported rows).
  const alreadyLocated = await prisma.startupLocation.findMany({
    where: {
      startupId: { in: unique },
      OR: [{ isRadarEligible: true }, { source: "MANUAL", verified: true }],
    },
    select: { startupId: true },
  });
  for (const row of alreadyLocated) done.add(row.startupId);
  const remaining = unique.filter((id) => !done.has(id));
  if (remaining.length === 0) return [];

  await prisma.startupLocationEnrichment.createMany({
    data: remaining.map((startupId) => ({
      id: enrichmentId(startupId),
      startupId,
      status: "PENDING" as EnrichmentStatus,
    })),
    skipDuplicates: true,
  });
  return remaining;
}

export interface StartupEnrichmentState {
  status: EnrichmentStatus;
  locationsFound: number;
  locationsRadarEligible: number;
  website: string | null;
}

/** Batch read of enrichment state for a set of startup ids (1 query). */
export async function getEnrichmentStates(startupIds: string[]): Promise<Map<string, StartupEnrichmentState>> {
  const unique = Array.from(new Set(startupIds.filter(Boolean)));
  if (unique.length === 0) return new Map();
  const rows = await prisma.startupLocationEnrichment.findMany({
    where: { startupId: { in: unique } },
    select: {
      startupId: true,
      status: true,
      locationsFound: true,
      locationsRadarEligible: true,
      website: true,
    },
  });
  return new Map(
    rows.map((r) => [
      r.startupId,
      {
        status: r.status,
        locationsFound: r.locationsFound,
        locationsRadarEligible: r.locationsRadarEligible,
        website: r.website,
      },
    ])
  );
}

/**
 * Claim up to `limit` startups that need enrichment, oldest-queued first:
 *   1. rows PENDING
 *   2. rows FAILED whose cooldown (nextAttemptAt) has passed
 *   3. rows RUNNING but silent for RUNNING_STALE_MS (crashed claims)
 *   4. startups with NO enrichment row yet (legacy crawler startups)
 *
 * Claimed rows flip to RUNNING (attempts+1, lastAttemptAt=now) inside one
 * transaction. Bounded concurrency is enforced by the caller; runs should use
 * a single drainer process.
 */
export async function claimEnrichmentBatch(limit: number): Promise<EnrichmentCandidate[]> {
  const now = new Date();
  const staleBefore = new Date(Date.now() - RUNNING_STALE_MS);

  const picks: { startupId: string }[] = [];
  const pickedIds = new Set<string>();
  const addPicks = (rows: { startupId: string }[]) => {
    for (const r of rows) {
      if (!pickedIds.has(r.startupId)) {
        pickedIds.add(r.startupId);
        picks.push(r);
      }
    }
  };

  // Attempts cap: after AUTO_ENRICHMENT_MAX_ATTEMPTS failed attempts a
  // company is considered automation-exhausted. It stays OUT of the claim
  // set (no more external calls) and becomes the admin queue's human
  // fallback — automation must not retry forever.
  const attemptsCap = AUTO_ENRICHMENT_MAX_ATTEMPTS - 1;

  let remaining = limit;
  if (remaining > 0) {
    const rows = await prisma.startupLocationEnrichment.findMany({
      where: { status: "PENDING", adminState: { not: "ADMIN_RESOLVED" } },
      orderBy: { createdAt: "asc" },
      take: remaining,
      select: { startupId: true },
    });
    addPicks(rows);
    remaining = limit - picks.length;
  }
  if (remaining > 0) {
    const rows = await prisma.startupLocationEnrichment.findMany({
      where: {
        status: "FAILED",
        nextAttemptAt: { lte: now },
        attempts: { lte: attemptsCap },
        adminState: { not: "ADMIN_RESOLVED" },
      },
      orderBy: { nextAttemptAt: "asc" },
      take: remaining,
      select: { startupId: true },
    });
    addPicks(rows);
    remaining = limit - picks.length;
  }
  if (remaining > 0) {
    const rows = await prisma.startupLocationEnrichment.findMany({
      where: {
        status: "RUNNING",
        lastAttemptAt: { lte: staleBefore },
        attempts: { lte: attemptsCap },
        adminState: { not: "ADMIN_RESOLVED" },
      },
      orderBy: { lastAttemptAt: "asc" },
      take: remaining,
      select: { startupId: true },
    });
    addPicks(rows);
    remaining = limit - picks.length;
  }
  if (remaining > 0) {
    // Legacy branch: startups with no enrichment row yet. Companies that
    // already have a verified MANUAL or radar-eligible location are excluded
    // — never create location enrichment work for an already-located company.
    const rows = await prisma.startup.findMany({
      where: {
        locationEnrichment: { is: null },
        locations: { none: { OR: [{ isRadarEligible: true }, { source: "MANUAL", verified: true }] } },
      },
      orderBy: { createdAt: "asc" },
      take: remaining,
      select: { id: true },
    });
    addPicks(rows.map((r) => ({ startupId: r.id })));
  }

  if (picks.length === 0) return [];

  const startupIds = picks.map((p) => p.startupId);

  // Claim everything atomically.
  await prisma.$transaction(async (tx) => {
    const states = await tx.startupLocationEnrichment.findMany({
      where: { startupId: { in: startupIds } },
      select: { startupId: true },
    });
    const have = new Set(states.map((s) => s.startupId));
    if (have.size > 0) {
      await tx.startupLocationEnrichment.updateMany({
        where: { startupId: { in: Array.from(have) } },
        data: { status: "RUNNING", attempts: { increment: 1 }, lastAttemptAt: now, nextAttemptAt: null },
      });
    }
    const missingIds = startupIds.filter((id) => !have.has(id));
    if (missingIds.length > 0) {
      await tx.startupLocationEnrichment.createMany({
        data: missingIds.map((startupId) => ({
          id: enrichmentId(startupId),
          startupId,
          status: "RUNNING" as EnrichmentStatus,
          attempts: 1,
          lastAttemptAt: now,
        })),
        skipDuplicates: true,
      });
    }
  });

  const startups = await prisma.startup.findMany({
    where: { id: { in: startupIds } },
    select: { id: true, name: true, city: true, website: true, domain: true, area: true, location: true },
  });
  const byId = new Map(startups.map((s) => [s.id, s]));
  const careerByStartup = await getCareerSiteUrlsByCompany(startups.map((s) => s.name));
  return startupIds
    .map((id) => byId.get(id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map((s) => ({
      startupId: s.id,
      name: s.name,
      city: s.city,
      website: s.website || s.domain,
      careerSiteUrls: careerByStartup.get(s.name) || [],
      area: s.area,
      location: s.location,
    }));
}

/**
 * Batched lookup of a company's own job posting URLs (applyUrl) — the crawl
 * pipeline populates `normalizedCompany` on every job, so a single `IN` query
 * covers the whole batch (no N+1). Matches by normalized name (lowercased
 * company string) with an exact-name OR fallback.
 */
export async function getCareerSiteUrlsByCompany(names: string[]): Promise<Map<string, string[]>> {
  const unique = Array.from(new Set(names.filter(Boolean)));
  if (unique.length === 0) return new Map();
  const lower = unique.map((n) => n.toLowerCase());
  try {
    const rows = await prisma.job.findMany({
      where: {
        AND: [
          { applyUrl: { not: null } },
          { NOT: { applyUrl: { equals: "" } } },
          { OR: [{ normalizedCompany: { in: lower } }, { company: { in: unique } }] },
        ],
      },
      select: { normalizedCompany: true, company: true, applyUrl: true },
      take: 500,
    });
    const out = new Map<string, string[]>();
    for (const name of unique) {
      const urls: string[] = [];
      for (const row of rows) {
        const matches = row.normalizedCompany === name.toLowerCase() || row.company === name;
        if (matches && row.applyUrl) urls.push(row.applyUrl);
      }
      if (urls.length > 0) {
        out.set(name, Array.from(new Set(urls)).slice(0, 5));
      }
    }
    return out;
  } catch (err) {
    return new Map();
  }
}

/** Mark a claimed startup as failed and schedule its next attempt. */
export async function failEnrichment(startupId: string, category: string, message: string): Promise<void> {
  const row = await prisma.startupLocationEnrichment.findUnique({
    where: { startupId },
    select: { attempts: true },
  });
  // attempts was already incremented at claim time.
  const attempts = Math.max(1, row?.attempts || 1);
  const nextAttemptAt = new Date(Date.now() + cooldownMsForAttempt(attempts));
  await prisma.startupLocationEnrichment.update({
    where: { startupId },
    data: {
      status: "FAILED",
      nextAttemptAt,
      lastError: message.slice(0, 2000),
      lastErrorCategory: category,
      cooldownReason: category,
    },
  });
}

// ── Coordinate resolution (address-only, cached) ──────────────────────────

/**
 * Resolve coordinates for a full street-level address.
 *
 * Pipeline (in order — each step only runs when the previous returned null):
 *   1. Redis geocode cache   — address keyed, 90-day TTL, zero network calls
 *   2. Nominatim             — rate-limited 1 req/s, India-scoped
 *   3. India geocoder        — Photon (keyless) → MapmyIndia (optional key)
 *                              runs ONLY when INDIA_GEOCODER_ENABLED=true and
 *                              Nominatim returned null for this address
 *
 * Pass `knownCity` (the stored StartupLocation.city) so the India geocoder
 * can pre-filter demonstrably non-NCR cities without any external call.
 *
 * A rejected hit (failed address corroboration) is deliberately NOT cached at
 * any step — the cache must never poison future attempts with a wrong point.
 *
 * Returns null when nothing resolves — never substitutes a centroid/jitter.
 */
export async function resolveAddressCoordinates(
  fullAddress: string,
  knownCity?: string | null
): Promise<{ latitude: number; longitude: number } | null> {
  // ── 1. Cache ──────────────────────────────────────────────────────────
  const cached = await getCachedGeocode(fullAddress);
  if (cached && cached.latitude != null && cached.longitude != null) {
    return { latitude: cached.latitude, longitude: cached.longitude };
  }

  // ── 2. Nominatim ──────────────────────────────────────────────────────
  const nominatimResult = await geocodeAddress(fullAddress);
  if (nominatimResult) {
    // VERIFY the hit against the address before trusting / caching it.
    // Free geocoders fuzzy-match Indian sector-grid addresses to wrong places;
    // a rejected hit is deliberately NOT cached.
    if (!geocodeHitMatchesAddress(nominatimResult.displayName, fullAddress)) {
      // Fall through to the India fallback below.
    } else {
      await setCachedGeocode(fullAddress, {
        latitude: nominatimResult.latitude,
        longitude: nominatimResult.longitude,
        displayName: nominatimResult.displayName,
        category: nominatimResult.category,
        provider: "nominatim",
      });
      return { latitude: nominatimResult.latitude, longitude: nominatimResult.longitude };
    }
  }

  // ── 3. India geocoder fallback ────────────────────────────────────────
  // Called ONLY when Nominatim returned null or its hit failed verification.
  // geocodeAddressIndia() is a no-op when INDIA_GEOCODER_ENABLED != "true".
  // knownCity is forwarded so demonstrably non-NCR cities are pre-filtered
  // (zero external calls for Mumbai, Bengaluru, China etc.).
  const indiaStats: { provider?: "photon" | "mapmyindia" | null; externalCallsMade?: number; retriesUsed?: number; rejectedByVerification?: boolean; skippedNonNcr?: boolean } = {};
  const indiaResult = await geocodeAddressIndia(fullAddress, indiaStats, knownCity);
  if (indiaResult) {
    await setCachedGeocode(fullAddress, {
      latitude: indiaResult.latitude,
      longitude: indiaResult.longitude,
      displayName: indiaResult.displayName,
      category: indiaResult.category,
      provider: indiaStats.provider === "mapmyindia" ? "mapmyindia" : "photon",
    });
    return { latitude: indiaResult.latitude, longitude: indiaResult.longitude };
  }

  return null;
}

// ── Radar flags sync (eligibility + primary + startup display) ───────────

export interface RadarFlagSync {
  eligible: number;
  primary: StartupLocation | null;
}

/**
 * Recompute isRadarEligible / isPrimary across a startup's location rows and
 * keep the Startup.city / Startup.location display fields consistent with the
 * verified marker. Corrective updates are applied only when flags drift.
 */
export async function syncRadarFlags(startupId: string): Promise<RadarFlagSync> {
  const locations = await prisma.startupLocation.findMany({
    where: { startupId },
    orderBy: { createdAt: "asc" },
  });

  // Correct any eligibility drift (e.g. after a backlog geocode retry).
  // MANUAL and ADMIN verified locations are authoritative: the admin explicitly
  // approved/entered those coordinates and they must never be stripped or
  // downgraded by automated precision checks.
  const corrections = locations.filter((l) => {
    const isAdminOrManual = (l.source === "ADMIN" || l.source === "MANUAL") && l.verified;
    if (isAdminOrManual) {
      const hasValidCoords = l.latitude != null && l.longitude != null && !(l.latitude === 0 && l.longitude === 0);
      const shouldBeEligible = hasValidCoords && isWithinDelhiNcr(l.latitude, l.longitude);
      return l.isRadarEligible !== shouldBeEligible || !isRadarEligiblePrecision(l.precision);
    }
    const should = isRadarEligiblePrecision(l.precision) && l.latitude != null && l.longitude != null && isWithinDelhiNcr(l.latitude, l.longitude);
    return l.isRadarEligible !== should;
  });

  for (const loc of corrections) {
    const isAdminOrManual = (loc.source === "ADMIN" || loc.source === "MANUAL") && loc.verified;
    const hasValidCoords = loc.latitude != null && loc.longitude != null && !(loc.latitude === 0 && loc.longitude === 0);
    const targetEligible = isAdminOrManual
      ? hasValidCoords && isWithinDelhiNcr(loc.latitude, loc.longitude)
      : isRadarEligiblePrecision(loc.precision) && hasValidCoords && isWithinDelhiNcr(loc.latitude, loc.longitude);
    
    const updateData: { isRadarEligible: boolean; precision?: LocationPrecision } = {
      isRadarEligible: targetEligible,
    };
    if (isAdminOrManual && !isRadarEligiblePrecision(loc.precision)) {
      updateData.precision = "EXACT_ADDRESS";
    }

    await prisma.startupLocation.update({
      where: { id: loc.id },
      data: updateData,
    });
  }
  const refreshed = corrections.length > 0
    ? await prisma.startupLocation.findMany({ where: { startupId }, orderBy: { createdAt: "asc" } })
    : locations;

  const eligible = refreshed.filter((l) => l.isRadarEligible);
  const primary = selectPrimaryEligibleLocation(refreshed);

  const primaryUpdates = refreshed
    .filter((l) => l.isPrimary !== (primary ? l.id === primary.id : false))
    .map((l) =>
      prisma.startupLocation.update({
        where: { id: l.id },
        data: { isPrimary: primary ? l.id === primary.id : false },
      })
    );
  if (primaryUpdates.length > 0) await prisma.$transaction(primaryUpdates);

  if (primary) {
    const markerCity = canonicalNcrCity(primary.city) || canonicalNcrCity(primary.address);
    const startup = await prisma.startup.findUnique({
      where: { id: startupId },
      select: { city: true, location: true },
    });
    const data: { city?: string; location?: string } = {};
    if (markerCity && startup?.city !== markerCity) data.city = markerCity;
    if (primary.address && startup?.location !== primary.address) data.location = primary.address;
    if (Object.keys(data).length > 0) {
      await prisma.startup.update({ where: { id: startupId }, data });
    }
  }

  return { eligible: eligible.length, primary };
}

// ── Persist discovered locations ──────────────────────────────────────────

/**
 * Store discovered offices for a startup (geocoding street-level India
 * addresses here — one shared, rate-limited + cached path for every entry
 * source) and sync Radar flags.
 */
export async function succeedEnrichment(
  startupId: string,
  offices: DiscoveredOffice[],
  website: string | null
): Promise<EnrichmentSummary> {
  const candidates = offices.filter(
    (o) => Boolean((o.streetAddress && o.streetAddress.trim()) || (o.address && o.address.trim()))
  );

  const existingRows = candidates.length > 0
    ? await prisma.startupLocation.findMany({ where: { startupId } })
    : [];
  const byKey = new Map(
    existingRows.map((r) => [normalizeAddressForKey(r.address || r.streetAddress || ""), r])
  );

  for (const office of candidates) {
    const precision: LocationPrecision = classifyLocationPrecision(office);
    const city = prettyCity(office.city || null);
    const country = (office.country || "India").trim();
    const isStreetLevel = isRadarEligiblePrecision(precision);
    const fullAddress = buildFullAddress({ ...office, city });

    let latitude: number | null = null;
    let longitude: number | null = null;
    let geocodeError: string | null = null;

    if (isStreetLevel && isIndiaCountry(country)) {
      const resolved = await resolveAddressCoordinates(fullAddress, city);
      if (resolved) {
        latitude = resolved.latitude;
        longitude = resolved.longitude;
      } else {
        geocodeError = "Geocoder could not resolve address (possibly outside India).";
      }
    } else if (!isIndiaCountry(country)) {
      geocodeError = `Office country "${country}" is outside India scope.`;
    } else {
      geocodeError = "City-level only — not geocoded.";
    }

    const radarEligible =
      isStreetLevel && latitude != null && longitude != null && isWithinDelhiNcr(latitude, longitude);

    const locationStatus = deriveLocationStatus({
      address: isStreetLevel ? fullAddress : null,
      latitude,
      longitude,
      verified: isStreetLevel,
    });

    const data = {
      startupId,
      address: isStreetLevel ? (fullAddress || null) : null,
      streetAddress: isStreetLevel ? (office.streetAddress || null) : null,
      city,
      region: office.region ? prettyCity(office.region) : null,
      postalCode: isStreetLevel ? (office.postalCode || extractPostalCode(fullAddress)) : null,
      country,
      latitude,
      longitude,
      locationStatus,
      source: office.source,
      sourceUrl: office.sourceUrl || null,
      precision,
      confidence: isStreetLevel ? (precision === "EXACT_ADDRESS" ? 0.95 : 0.9) : null,
      verified: isStreetLevel,
      isRadarEligible: radarEligible,
      geocodeError,
      lastVerifiedAt: new Date(),
    };

    const key = isStreetLevel
      ? normalizeAddressForKey(fullAddress)
      : (city ? `city:${normalizeAddressForKey(city)}` : "");
    const existing = key ? byKey.get(key) : undefined;

    if (existing) {
      // NEVER overwrite manual/admin verified locations or higher-priority sources
      if (!canOverwriteLocation(existing.source, existing.verified, office.source)) {
        continue;
      }
      // NEVER downgrade an existing radar-eligible or higher-precision record with a weaker result
      if (existing.isRadarEligible && !radarEligible) {
        continue;
      }
      if (isRadarEligiblePrecision(existing.precision) && !isStreetLevel) {
        continue;
      }
      await prisma.startupLocation.update({ where: { id: existing.id }, data });
    } else {
      await prisma.startupLocation.create({ data });
    }
  }

  const { eligible } = await syncRadarFlags(startupId);
  const locations = await prisma.startupLocation.count({ where: { startupId } });

  // Crawler startups were previously stamped with city-centroid coordinates
  // (the bug this registry fixes). Now that the registry is authoritative,
  // drop those unverified points — a Radar marker exists ONLY via an eligible
  // registry location, so nothing is lost and the DB stops claiming
  // coordinates that were never verified.
  const startupRow = await prisma.startup.findUnique({
    where: { id: startupId },
    select: { dataSource: true, latitude: true },
  });
  if (startupRow && startupRow.dataSource === "crawler" && startupRow.latitude != null) {
    await prisma.startup.update({
      where: { id: startupId },
      data: { latitude: null, longitude: null },
    });
  }

  await prisma.startupLocationEnrichment.update({
    where: { startupId },
    data: {
      status: "SUCCEEDED",
      nextAttemptAt: null,
      lastError: null,
      lastErrorCategory: null,
      cooldownReason: null,
      locationsFound: locations,
      locationsRadarEligible: eligible,
      website: website || undefined,
    },
  });

  return { locationsStored: locations, radarEligible: eligible, markerChanged: eligible > 0 };
}

// ── Geocode backlog (admin-triggered retry) ───────────────────────────────

/**
 * Retry geocoding for stored street-level addresses whose earlier geocode
 * failed (network blip, Nominatim hiccup, …). Bounded: `limit` rows max, one
 * address at a time. Returns rows that gained coordinates.
 */
export async function processGeocodeBacklog(limit: number): Promise<{ geocoded: number; failed: number; markersChanged: number }> {
  const rows = await prisma.startupLocation.findMany({
    where: {
      latitude: null,
      longitude: null,
      verified: true,
      precision: { in: ["EXACT_ADDRESS", "BUILDING_OFFICE"] },
    },
    orderBy: { updatedAt: "asc" },
    take: Math.min(200, Math.max(1, limit)),
    select: {
      id: true,
      startupId: true,
      address: true,
      city: true,
      country: true,
      precision: true,
    },
  });

  let geocoded = 0;
  let failed = 0;
  const touchedStartups = new Set<string>();

  for (const row of rows) {
    const fullAddress = row.address || "";
    const resolved = fullAddress && isIndiaCountry(row.country)
      ? await resolveAddressCoordinates(fullAddress, row.city)
      : null;
    if (resolved) {
      const eligible =
        isRadarEligiblePrecision(row.precision) &&
        isWithinDelhiNcr(resolved.latitude, resolved.longitude);
      await prisma.startupLocation.update({
        where: { id: row.id },
        data: {
          latitude: resolved.latitude,
          longitude: resolved.longitude,
          geocodeError: null,
          isRadarEligible: eligible,
        },
      });
      geocoded++;
      touchedStartups.add(row.startupId);
    } else {
      failed++;
      await prisma.startupLocation.update({
        where: { id: row.id },
        data: { geocodeError: "Backlog geocode retry failed (possibly outside India)." },
      });
    }
  }

  // Sync primary/city flags for every startup that gained a coordinate.
  for (const startupId of touchedStartups) {
    await syncRadarFlags(startupId);
  }

  return { geocoded, failed, markersChanged: touchedStartups.size };
}

// ── Radar marker selection ────────────────────────────────────────────────

/**
 * Deterministic primary-marker selection among a startup's radar-eligible
 * locations.
 *
 * Precedence:
 *   1. Source priority hierarchy (ADMIN / MANUAL = 100 > OFFICIAL_CONTACT_PAGE = 80 > ... > DISCOVERED = 10)
 *   2. Exact-address precision (EXACT_ADDRESS) over coarser / area matches
 *   3. Verified location status
 *   4. Preferred / matching city
 *   5. Most recently updated / verified (newest first)
 *   6. Deterministic ID ordering as final tie-breaker
 */
export function selectPrimaryEligibleLocation(
  locations: StartupLocation[],
  prefCity?: string | null
): StartupLocation | null {
  const eligible = locations.filter((l) => l.isRadarEligible && l.latitude != null && l.longitude != null);
  if (eligible.length === 0) return null;
  const pref = canonicalNcrCity(prefCity) || null;

  const sorted = [...eligible].sort((a, b) => {
    // 1. Source priority hierarchy (ADMIN / MANUAL = 100 > ... > DISCOVERED = 10)
    const aSourcePriority = LOCATION_SOURCE_PRIORITY[String(a.source).toUpperCase()] ?? 10;
    const bSourcePriority = LOCATION_SOURCE_PRIORITY[String(b.source).toUpperCase()] ?? 10;
    if (aSourcePriority !== bSourcePriority) {
      return bSourcePriority - aSourcePriority; // Higher priority first
    }

    // 2. Precision preference: exact address before coarser
    const aExact = a.precision === "EXACT_ADDRESS" ? 1 : (isRadarEligiblePrecision(a.precision) ? 0 : -1);
    const bExact = b.precision === "EXACT_ADDRESS" ? 1 : (isRadarEligiblePrecision(b.precision) ? 0 : -1);
    if (aExact !== bExact) {
      return bExact - aExact;
    }

    // 3. Verification status preference
    const aVerified = a.verified ? 1 : 0;
    const bVerified = b.verified ? 1 : 0;
    if (aVerified !== bVerified) {
      return bVerified - aVerified;
    }

    // 4. Preferred city match
    if (pref) {
      const aPrefMatch = canonicalNcrCity(a.city) === pref || canonicalNcrCity(a.address) === pref ? 1 : 0;
      const bPrefMatch = canonicalNcrCity(b.city) === pref || canonicalNcrCity(b.address) === pref ? 1 : 0;
      if (aPrefMatch !== bPrefMatch) {
        return bPrefMatch - aPrefMatch;
      }
    }

    // 5. Most recently updated / verified / created (newest first)
    const aTime = (a.lastVerifiedAt || a.updatedAt || a.createdAt).getTime();
    const bTime = (b.lastVerifiedAt || b.updatedAt || b.createdAt).getTime();
    if (aTime !== bTime) {
      return bTime - aTime;
    }

    // 6. Deterministic tie-breaker
    return a.id.localeCompare(b.id);
  });

  return sorted[0];
}

/**
 * For a set of startup ids, fetch each startup's single Radar display
 * location (2 bounded queries total — no N+1). Missing / outside NCR / not
 * eligible → no entry (the startup keeps its list row, but has no marker).
 */
export async function getRadarMarkerByStartup(startupIds: string[]): Promise<Map<string, StartupLocation>> {
  const unique = Array.from(new Set(startupIds.filter(Boolean)));
  if (unique.length === 0) return new Map();
  const rows = await prisma.startupLocation.findMany({
    where: {
      startupId: { in: unique },
      isRadarEligible: true,
      latitude: { not: null },
      longitude: { not: null },
    },
    orderBy: { createdAt: "asc" },
  });
  const grouped = new Map<string, StartupLocation[]>();
  for (const row of rows) {
    const list = grouped.get(row.startupId) || [];
    list.push(row);
    grouped.set(row.startupId, list);
  }
  const out = new Map<string, StartupLocation>();
  for (const [startupId, locs] of grouped) {
    const primary = selectPrimaryEligibleLocation(locs);
    if (primary) out.set(startupId, primary);
  }
  return out;
}

/** Single-startup variant for the [slug] detail endpoint. */
export async function getRadarMarkerForStartup(startupId: string): Promise<StartupLocation | null> {
  const map = await getRadarMarkerByStartup([startupId]);
  return map.get(startupId) || null;
}
