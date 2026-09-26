/**
 * Startup Radar — Location enrichment orchestrator
 *
 * Drains the per-company enrichment queue (PENDING / FAILED-due / never-queued)
 * through website discovery with strict bounds:
 *   - bounded concurrency (default 4, hard max 8)
 *   - one discovery per company (deduped per company across batches)
 *   - geocoding happens only for extracted street addresses, rate-limited and
 *     cached by the registry layer
 *   - Radar cache is invalidated ONCE per run when markers changed
 *
 * Never blocks job persistence: crawler paths only call
 * ensurePendingEnrichment(); the actual drain runs from a bounded script/worker.
 */

import {
  claimEnrichmentBatch,
  failEnrichment,
  succeedEnrichment,
  type EnrichmentCandidate,
  type DiscoveredOffice,
} from "./location-registry";
import { AUTO_ENRICHMENT_MAX_ATTEMPTS } from "./admin-location-validation";
import { discoverCompanyOffices } from "./website-discovery";
import { invalidateStartupRadarCache } from "./cache";
import { canonicalNcrCity, isRadarEligiblePrecision, parseAddressComponents } from "./address";
import { classifyLocationPrecision } from "./address";
import { getRedisClient } from "../redis";
import { prisma } from "../prisma";
import {
  resolveCompanyViaGooglePlaces,
  googleCandidateToOffice,
  HIGH_CONFIDENCE,
  MEDIUM_CONFIDENCE,
} from "./google-places";

// ── Tuning ────────────────────────────────────────────────────────────────

export const DEFAULT_BATCH_SIZE = 40;
export const DEFAULT_CONCURRENCY = 4;
export const MAX_CONCURRENCY = 8;

/** In-process guard: the same company is never enriched twice concurrently. */
const inFlight = new Set<string>();

// ── Stats ─────────────────────────────────────────────────────────────────

export interface EnrichmentRunStats {
  claimed: number;
  succeeded: number;
  failed: number;
  locationsFound: number;
  radarEligibleLocations: number;
  markerChanges: number;
  errors: string[];
  cacheInvalidated: boolean;
  durationMs: number;
  /** Set when the run did nothing because another drainer holds the lock. */
  skippedReason?: string;
}

export interface EnrichCompanyResult {
  status: "success" | "failed";
  website: string | null;
  locationsFound: number;
  radarEligible: number;
}

// ── Distributed drain lock (single drainer at a time) ────────────────────

const DRAIN_LOCK_KEY = "startup_radar:enrichment_drain_lock:v1";
/** Longer than the largest expected run (200 companies ≈ minutes); a crashed
 *  drainer's lock self-expires, so a stuck run cannot block forever. */
const DRAIN_LOCK_TTL_SECONDS = 30 * 60;

/** Atomic release: delete the lock only when we still own it. */
const RELEASE_LOCK_LUA = 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

/**
 * Try to acquire the cross-process drain lock. With Redis, only ONE drainer
 * (script or cron trigger) may claim enrichment batches at a time — two
 * concurrent claims would enrich the same companies twice and double the
 * website-fetch/geocode load. Without Redis (local dev), the in-process
 * inFlight guard still dedupes per company, so behavior degrades gracefully.
 */
async function acquireDrainLock(): Promise<{ release: () => Promise<void> } | null> {
  const redis = getRedisClient();
  if (!redis) return { release: async () => {} }; // no Redis → proceed unlocked
  const token = `drain-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    const ok = await redis.set(DRAIN_LOCK_KEY, token, "EX", DRAIN_LOCK_TTL_SECONDS, "NX");
    if (ok !== "OK") return null; // another drainer holds the lock
    return {
      release: async () => {
        try {
          await redis.eval(RELEASE_LOCK_LUA, 1, DRAIN_LOCK_KEY, token);
        } catch {
          /* lock expires on its own (TTL) */
        }
      },
    };
  } catch {
    // Redis error → same policy as the cache layer: proceed without the lock
    // rather than failing the crawler-side enrichment entirely.
    return { release: async () => {} };
  }
}

// ── Per-company work ──────────────────────────────────────────────────────

/**
 * Run website discovery for ONE company and persist verified offices.
 * Discovery + geocoding failures are non-fatal: the row stays FAILED and is
 * retried after its cooldown. Existing verified rows are never deleted.
 */
export async function enrichLocationForCompany(
  candidate: EnrichmentCandidate
): Promise<EnrichCompanyResult> {
  const { startupId, name, city, website, careerSiteUrls } = candidate;

  if (inFlight.has(startupId)) {
    return { status: "failed", website: null, locationsFound: 0, radarEligible: 0 };
  }
  inFlight.add(startupId);
  try {
    // Runtime guard (defense in depth — the claim query already filters):
    // a manually verified company must NEVER be auto-enriched again, and an
    // automation-exhausted company must not hammer external services. This
    // is the last line of defense if a stale candidate was claimed by an
    // older drainer before the cap existed.
    const state = await prisma.startupLocationEnrichment.findUnique({
      where: { startupId },
      select: { adminState: true, status: true, attempts: true },
    });
    if (state?.adminState === "ADMIN_RESOLVED") {
      return { status: "failed", website: null, locationsFound: 0, radarEligible: 0 };
    }
    if (
      state &&
      state.status === "FAILED" &&
      state.attempts >= AUTO_ENRICHMENT_MAX_ATTEMPTS &&
      state.adminState === "NONE"
    ) {
      // Exhausted and not yet flagged: flip it to NEEDS_ADMIN_REVIEW so the
      // admin queue surfaces it as the human fallback. No external calls are
      // made for this company on this or any future drain.
      await prisma.startupLocationEnrichment
        .update({ where: { startupId }, data: { adminState: "NEEDS_ADMIN_REVIEW" } })
        .catch(() => {});
      return { status: "failed", website: null, locationsFound: 0, radarEligible: 0 };
    }

    const discovery = await discoverCompanyOffices(name, website || null, careerSiteUrls || null);

    if (discovery.offices.length === 0) {
      const startup = await prisma.startup.findUnique({
        where: { id: startupId },
        select: { city: true, area: true, location: true },
      }).catch(() => null);
      const knownCity = startup?.city ?? city ?? null;

      const gPlace = await resolveCompanyViaGooglePlaces(name, knownCity, website || null);

      if (gPlace) {
        if (gPlace.confidence >= HIGH_CONFIDENCE) {
          // HIGH confidence — treat exactly like a website-discovered office
          const office = googleCandidateToOffice(gPlace, knownCity);
          const summary = await succeedEnrichment(startupId, [office], discovery.website);
          return {
            status: "success",
            website: discovery.website,
            locationsFound: summary.locationsStored,
            radarEligible: summary.radarEligible,
          };
        } else {
          // MEDIUM confidence — store the location but flag for admin review
          const office = googleCandidateToOffice(gPlace, knownCity);
          const summary = await succeedEnrichment(startupId, [office], discovery.website);
          if (summary.radarEligible === 0) {
            await prisma.startupLocationEnrichment
              .update({ where: { startupId }, data: { adminState: "NEEDS_ADMIN_REVIEW" } })
              .catch(() => {});
          }
          return {
            status: "success",
            website: discovery.website,
            locationsFound: summary.locationsStored,
            radarEligible: summary.radarEligible,
          };
        }
      }

      // ── Existing address fallback (Startup.area / Startup.location) ────
      // If website discovery and Google Places return 0 offices, check if the
      // startup record already carries a genuine physical address in area/location.
      const existingArea = candidate.area ?? startup?.area;
      const existingLocation = candidate.location ?? startup?.location;
      const addressCandidate = existingArea || existingLocation;

      if (addressCandidate) {
        const parsed = parseAddressComponents(addressCandidate);
        if (parsed && parsed.isStreetLevel) {
          const office: DiscoveredOffice = {
            streetAddress: parsed.streetAddress || addressCandidate,
            address: addressCandidate,
            city: parsed.city ?? knownCity,
            region: parsed.region,
            postalCode: parsed.postalCode,
            country: parsed.country,
            source: "IMPORTED",
          };
          const summary = await succeedEnrichment(startupId, [office], discovery.website);
          return {
            status: "success",
            website: discovery.website,
            locationsFound: summary.locationsStored,
            radarEligible: summary.radarEligible,
          };
        }
      }

      // No Google Places or existing physical address either — standard failure path
      const detail = discovery.errors[discovery.errors.length - 1] || "No office address found.";
      await failEnrichment(startupId, "no_verified_address", detail);
      return { status: "failed", website: discovery.website, locationsFound: 0, radarEligible: 0 };
    }

    const summary = await succeedEnrichment(startupId, discovery.offices, discovery.website);
    return {
      status: "success",
      website: discovery.website,
      locationsFound: summary.locationsStored,
      radarEligible: summary.radarEligible,
    };
  } catch (err: any) {
    await failEnrichment(startupId, "enrichment_error", err?.message || String(err)).catch(() => {});
    return { status: "failed", website: null, locationsFound: 0, radarEligible: 0 };
  } finally {
    inFlight.delete(startupId);
  }
}

/**
 * Enrich location for an individual startup on-demand (e.g. admin UI quick action).
 */
export async function enrichSingleStartup(startupId: string): Promise<EnrichCompanyResult & { details?: any }> {
  const startup = await prisma.startup.findUnique({
    where: { id: startupId },
    select: { id: true, name: true, city: true, website: true, domain: true, area: true, location: true },
  });

  if (!startup) {
    throw new Error(`Startup not found: ${startupId}`);
  }

  const { getCareerSiteUrlsByCompany } = await import("./location-registry");
  const careerByStartup = await getCareerSiteUrlsByCompany([startup.name]);

  const candidate: EnrichmentCandidate = {
    startupId: startup.id,
    name: startup.name,
    city: startup.city,
    website: startup.website || startup.domain,
    careerSiteUrls: careerByStartup.get(startup.name) || [],
    area: startup.area,
    location: startup.location,
  };

  const result = await enrichLocationForCompany(candidate);
  const updatedLocations = await prisma.startupLocation.findMany({
    where: { startupId },
    orderBy: { createdAt: "desc" },
  });

  return {
    ...result,
    details: {
      locations: updatedLocations,
    },
  };
}

// ── Bounded mapLimit (mirrors website-discovery helper) ───────────────────


async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => worker()));
  return results;
}

// ── Batch drain ───────────────────────────────────────────────────────────

export interface DrainOptions {
  batchSize?: number;
  concurrency?: number;
  /** Hard cap on companies processed in one run (0 = unlimited). */
  maxCompanies?: number;
  onProgress?: (done: number, total: number, msg: string) => void;
}

/**
 * Drain the enrichment queue in bounded batches.
 *
 * Marker-affecting runs invalidate the Startup Radar cache exactly ONCE at the
 * end. A run that changed nothing never touches the cache.
 */
export async function drainLocationEnrichment(options: DrainOptions = {}): Promise<EnrichmentRunStats> {
  const batchSize = Math.min(200, Math.max(1, options.batchSize || DEFAULT_BATCH_SIZE));
  const concurrency = Math.min(MAX_CONCURRENCY, Math.max(1, options.concurrency || DEFAULT_CONCURRENCY));
  const maxCompanies = Math.max(0, options.maxCompanies || 0);
  const onProgress = options.onProgress;

  const stats: EnrichmentRunStats = {
    claimed: 0,
    succeeded: 0,
    failed: 0,
    locationsFound: 0,
    radarEligibleLocations: 0,
    markerChanges: 0,
    errors: [],
    cacheInvalidated: false,
    durationMs: 0,
  };
  const startedAt = Date.now();

  const lock = await acquireDrainLock();
  if (!lock) {
    stats.skippedReason = "another enrichment drain is already running";
    stats.durationMs = Date.now() - startedAt;
    return stats;
  }

  try {
    await drainLoop(batchSize, concurrency, maxCompanies, onProgress, stats);
  } finally {
    await lock.release();
  }

  stats.durationMs = Date.now() - startedAt;
  return stats;
}

async function drainLoop(
  batchSize: number,
  concurrency: number,
  maxCompanies: number,
  onProgress: DrainOptions["onProgress"],
  stats: EnrichmentRunStats
): Promise<void> {
  let processed = 0;

  for (;;) {
    if (maxCompanies > 0 && processed >= maxCompanies) break;
    const want = Math.min(batchSize, maxCompanies > 0 ? maxCompanies - processed : batchSize);
    if (want <= 0) break;

    const candidates = await claimEnrichmentBatch(want);
    if (candidates.length === 0) break;
    stats.claimed += candidates.length;

    const outcomes = await mapLimit(candidates, concurrency, async (candidate) => {
      const label = `${candidate.name}`;
      try {
        const result = await enrichLocationForCompany(candidate);
        processed++;
        onProgress?.(processed, stats.claimed, `${label} → ${result.status} (${result.radarEligible} radar-eligible)`);
        if (result.status === "success") {
          stats.succeeded++;
          stats.locationsFound += result.locationsFound;
          stats.radarEligibleLocations += result.radarEligible;
          if (result.radarEligible > 0) stats.markerChanges++;
        } else {
          stats.failed++;
        }
        return result;
      } catch (err: any) {
        stats.failed++;
        stats.errors.push(`${label}: ${err?.message || err}`);
        return { status: "failed" as const, website: null, locationsFound: 0, radarEligible: 0 };
      }
    });

    const anyMarkerChange = outcomes.some((o) => o.radarEligible > 0);
    if (anyMarkerChange) {
      // Defer actual invalidation to the end (single call for the whole run).
      stats.markerChanges = Math.max(stats.markerChanges, 1);
    }

    // Stop when a batch produced zero candidates (queue drained).
    if (candidates.length < want) break;
    // Safety valve: never loop unbounded on pathological state.
    if (processed >= 5000) break;
  }

  if (stats.markerChanges > 0) {
    await invalidateStartupRadarCache().catch((err: any) => {
      stats.errors.push(`Cache invalidation failed: ${err?.message || err}`);
    });
    stats.cacheInvalidated = true;
  }
}

// ── Dry-run support (peek without claiming) ───────────────────────────────

export interface DryRunRow {
  name: string;
  website: string | null;
  officesFound: number;
  ncrCityOffices: number;
  note: string;
}

/**
 * Analyze up to `limit` companies WITHOUT writing anything: no enrichment
 * claims, no geocoding, no cache writes. Reports per company:
 *   - whether an official site / street addresses were found
 *   - how many would be Radar-eligible (street-level NCR city only — the real
 *     gate also requires geocoding inside the NCR bounds)
 */
export async function dryRunAnalysis(limit: number): Promise<DryRunRow[]> {
  const { prisma } = await import("@/lib/prisma");
  const { getCareerSiteUrlsByCompany } = await import("./location-registry");
  const rows = await prisma.startup.findMany({
    where: {
      OR: [
        { locationEnrichment: { is: null } },
        { locationEnrichment: { status: { in: ["PENDING", "FAILED"] } } },
      ],
      // Never dry-run companies that are admin-resolved or already located.
      locations: { none: { OR: [{ isRadarEligible: true }, { source: "MANUAL", verified: true }] } },
      locationEnrichment: { adminState: { not: "ADMIN_RESOLVED" } },
    },
    orderBy: { createdAt: "asc" },
    take: Math.min(200, Math.max(1, limit)),
    select: { id: true, name: true, website: true, domain: true },
  });
  const careerByStartup = await getCareerSiteUrlsByCompany(rows.map((r) => r.name));

  const out: DryRunRow[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const discovery = await discoverCompanyOffices(row.name, row.website || row.domain || null, careerByStartup.get(row.name) || null);
    let ncrCityOffices = 0;
    for (const office of discovery.offices) {
      const precision = classifyLocationPrecision(office);
      if (isRadarEligiblePrecision(precision) && canonicalNcrCity(office.city)) ncrCityOffices++;
    }
    out.push({
      name: row.name,
      website: discovery.website,
      officesFound: discovery.offices.length,
      ncrCityOffices,
      note: discovery.offices.length === 0 ? discovery.errors[discovery.errors.length - 1] || "no address found" : "ok",
    });
  }
  return out;
}
