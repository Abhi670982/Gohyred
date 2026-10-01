/**
 * Lightweight company-email-availability read model.
 *
 * ─── WHY THIS EXISTS ───────────────────────────────────────────────────────
 * A job card must show a Gmail icon only when its company has an eligible
 * outreach address. Doing that naively is the single worst thing this feature
 * could do to the jobs listing page, so this module is built around three hard
 * constraints:
 *
 *  1. NO N+1. Availability for a whole page of jobs is resolved with exactly ONE
 *     indexed query over the DISTINCT company names on that page.
 *  2. NO PROVIDER CALLS AT RENDER. Nothing here touches BBOT, OpenEnrich,
 *     Apollo, or Prospeo. This is a pure database read of a denormalized flag.
 *  3. NO RAW ADDRESSES LEAVE THE DATABASE. This module returns a boolean and a
 *     count. Addresses are only exposed through the explicit, rate-limited
 *     contacts endpoint.
 *
 * The join key is `startups.outreach_name`, an exact normalized name written on
 * startup upsert and by the backfill script. Exact matching is deliberate: the
 * fuzzy name matcher Startup Radar already uses is not safe on a hot path and
 * could attach one company's email to another's card.
 */

import { prisma } from "@/lib/prisma";
import { isOutreachEnabled } from "./config";
import { normalizeOutreachCompanyName } from "./domain";

export interface CompanyEmailAvailability {
  hasOutreachEmail: boolean;
  outreachCount: number;
}

const FALSE: CompanyEmailAvailability = { hasOutreachEmail: false, outreachCount: 0 };

/** Upper bound on names in a single `IN` clause. Keeps the query bounded. */
const MAX_NAMES_PER_QUERY = 200;

/** Cache TTL. Availability changes only when an enrichment run finishes. */
const AVAILABILITY_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 5000;

interface CacheEntry {
  value: CompanyEmailAvailability;
  expiresAt: number;
}

/**
 * Bounded in-process cache. This is a latency optimization, not a correctness
 * one: the source of truth is the database, and an enrichment run that changes
 * availability is expected to invalidate (see `invalidateAvailabilityCache`).
 */
const cache = new Map<string, CacheEntry>();

function cacheGet(key: string): CompanyEmailAvailability | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function cacheSet(key: string, value: CompanyEmailAvailability): void {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(key, { value, expiresAt: Date.now() + AVAILABILITY_CACHE_TTL_MS });
}

export function invalidateAvailabilityCache(outreachName?: string | null): void {
  if (outreachName) cache.delete(outreachName);
  else cache.clear();
}

/**
 * Resolve availability for a batch of raw company names.
 *
 * Returns a map keyed by the SAME normalized value the caller passed in, so the
 * caller never has to know the normalization rule. Names with no startup row,
 * no enrichment row, or no eligible address resolve to `false` — they are not
 * an error, they are the common case.
 */
export async function getAvailabilityForCompanyNames(
  rawNames: Array<string | null | undefined>,
): Promise<Map<string, CompanyEmailAvailability>> {
  const out = new Map<string, CompanyEmailAvailability>();
  if (rawNames.length === 0) return out;
  // Feature off: answer from memory, never touch the database.
  if (!isOutreachEnabled()) return out;

  // Normalize, drop empties, dedupe — one `IN` clause over distinct keys only.
  const keys = new Set<string>();
  for (const name of rawNames) {
    const key = normalizeOutreachCompanyName(name);
    if (key) keys.add(key);
  }
  if (keys.size === 0) return out;

  const keyList = [...keys];
  for (const key of keyList) {
    const hit = cacheGet(key);
    if (hit) out.set(key, hit);
  }

  const missing = keyList.filter((key) => !out.has(key));
  for (const key of missing) out.set(key, FALSE);

  const batches: string[][] = [];
  for (let i = 0; i < missing.length; i += MAX_NAMES_PER_QUERY) {
    batches.push(missing.slice(i, i + MAX_NAMES_PER_QUERY));
  }

  for (const batch of batches) {
    if (batch.length === 0) continue;
    try {
      // ONE query for the whole page. `emailEnrichment` is a 1:1 relation, so
      // this is a join, not a per-row lookup.
      const rows = await prisma.startup.findMany({
        where: { outreachName: { in: batch }, isDeleted: false },
        select: {
          outreachName: true,
          emailEnrichment: {
            select: { hasOutreachEmail: true, outreachCount: true },
          },
        },
      });

      for (const row of rows) {
        if (!row.outreachName) continue;
        const enrichment = row.emailEnrichment;
        const value: CompanyEmailAvailability = enrichment?.hasOutreachEmail
          ? { hasOutreachEmail: true, outreachCount: enrichment.outreachCount }
          : FALSE;
        out.set(row.outreachName, value);
        cacheSet(row.outreachName, value);
      }
    } catch (err) {
      // Availability is an enhancement, never a reason to fail a listing.
      console.warn(
        `[Outreach] availability lookup failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  return out;
}

/**
 * Availability for ONE startup. Used by the outreach contacts endpoint.
 */
export async function getAvailabilityForStartup(startupId: string): Promise<CompanyEmailAvailability> {
  if (!isOutreachEnabled()) return FALSE;
  try {
    const row = await prisma.startup.findUnique({
      where: { id: startupId },
      select: {
        emailEnrichment: { select: { hasOutreachEmail: true, outreachCount: true } },
      },
    });
    if (!row?.emailEnrichment?.hasOutreachEmail) return FALSE;
    return { hasOutreachEmail: true, outreachCount: row.emailEnrichment.outreachCount };
  } catch {
    return FALSE;
  }
}

/**
 * Resolve a single raw company name to its availability boolean.
 * Convenience wrapper for the job-card mapper.
 */
export async function getAvailabilityForCompanyName(rawName: string | null | undefined): Promise<CompanyEmailAvailability> {
  const key = normalizeOutreachCompanyName(rawName);
  if (!key) return FALSE;
  const map = await getAvailabilityForCompanyNames([key]);
  return map.get(key) ?? FALSE;
}

/**
 * Attach `hasOutreachEmail` to a page of already-mapped job rows using ONE
 * batched query. Called BEFORE the jobs payload is written to the cache, so a
 * cache hit costs zero extra queries.
 */
export async function attachAvailabilityToJobs<T extends { company?: string | null }>(
  rows: T[],
): Promise<Array<T & { hasOutreachEmail: boolean }>> {
  if (rows.length === 0) return rows as Array<T & { hasOutreachEmail: boolean }>;

  const names = rows.map((row) => row.company);
  const availability = await getAvailabilityForCompanyNames(names);

  return rows.map((row) => {
    const key = normalizeOutreachCompanyName(row.company);
    const entry = key ? availability.get(key) : undefined;
    return { ...row, hasOutreachEmail: entry?.hasOutreachEmail ?? false };
  });
}