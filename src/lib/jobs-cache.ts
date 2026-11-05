/**
 * Shared Server-Side Jobs Redis Cache
 *
 * Page/query-level caching for non-personalized Jobs listing results.
 * - 6-hour TTL (DEFAULT_JOBS_CACHE_TTL)
 * - Redis-native LRU eviction (no application-level key scanner)
 * - MAX_JOBS_CACHE_ENTRY_BYTES size guard
 * - Dataset versioning (jobsVersion) for bulk invalidation
 * - Source-aware versioning (careers vs portals)
 * - Stale-while-revalidate behavior
 * - Distributed single-flight / stampede protection via Redis SETNX
 * - Normalized cache keys (no user data)
 * - Lightweight observability counters
 */

import fs from "fs";
import os from "os";
import path from "path";
import { getRedisClient } from "./redis";

// ─── Constants ───────────────────────────────────────────────────────────────

/** 6 hours in seconds — intentional, not 5, not 10 */
export const DEFAULT_JOBS_CACHE_TTL_SECONDS = 6 * 60 * 60; // 21600

/** Stale window: how long after TTL a cached entry is still served immediately */
export const STALE_WINDOW_SECONDS = 1 * 60 * 60; // 3600

/** Hard expiry = TTL + stale window. After this, entry is treated as a miss. */
export const HARD_EXPIRY_SECONDS = DEFAULT_JOBS_CACHE_TTL_SECONDS + STALE_WINDOW_SECONDS; // 25200

/** Maximum serialized cache entry size: 512 KB */
export const MAX_JOBS_CACHE_ENTRY_BYTES = 512 * 1024;

/** Single-flight lock TTL in seconds */
export const SINGLE_FLIGHT_LOCK_TTL = 30;

/** Key prefix */
const PREFIX = "jobs:";

/**
 * Shared key for the active-careers row count served by /api/company-careers.
 * Lives in the generic server cache (Redis + in-memory, single-flight), not in
 * the versioned listing cache, because it is one number rather than a page of
 * rows. Invalidation happens in invalidateJobsCacheAfterMutation().
 */
export const ACTIVE_CAREERS_COUNT_CACHE_KEY = "jobs:careers:active-count";
export const PORTAL_COUNTS_CACHE_KEY = "jobs:portal-counts";

// ─── Observability Counters (in-memory, per-instance) ────────────────────────

interface CacheMetrics {
  hit: number;
  miss: number;
  staleHit: number;
  refreshStarted: number;
  refreshCompleted: number;
  refreshFailed: number;
  lockAcquired: number;
  lockContended: number;
  writeSkipped: number;
  redisError: number;
  totalRequests: number;
}

const metrics: CacheMetrics = {
  hit: 0, miss: 0, staleHit: 0,
  refreshStarted: 0, refreshCompleted: 0, refreshFailed: 0,
  lockAcquired: 0, lockContended: 0,
  writeSkipped: 0, redisError: 0, totalRequests: 0,
};

/** Increment a counter (fire-and-forget, never throws) */
export function incMetric(name: keyof CacheMetrics): void {
  try { metrics[name]++; } catch {}
}

/** Get a snapshot of current metrics (resets counters) */
export function getAndResetMetrics(): CacheMetrics & { hitRate: string } {
  const snapshot = { ...metrics };
  const total = snapshot.hit + snapshot.miss + snapshot.staleHit;
  snapshot.totalRequests = total;
  const hitRate = total > 0 ? `${((snapshot.hit / total) * 100).toFixed(1)}%` : "n/a";
  // Reset
  metrics.hit = 0; metrics.miss = 0; metrics.staleHit = 0;
  metrics.refreshStarted = 0; metrics.refreshCompleted = 0; metrics.refreshFailed = 0;
  metrics.lockAcquired = 0; metrics.lockContended = 0;
  metrics.writeSkipped = 0; metrics.redisError = 0; metrics.totalRequests = 0;
  return { ...snapshot, hitRate };
}

// ─── Local In-Memory Fallback (Active when Redis is not connected) ───────────
const globalForCache = globalThis as unknown as {
  __devJobsMemoryStore?: Map<string, { value: string; expiresAt: number }>;
};
if (!globalForCache.__devJobsMemoryStore) {
  globalForCache.__devJobsMemoryStore = new Map();
}
const devMemoryStore = globalForCache.__devJobsMemoryStore;

function getDevMemory(key: string): string | null {
  const item = devMemoryStore.get(key);
  if (!item) return null;
  if (Date.now() > item.expiresAt) {
    devMemoryStore.delete(key);
    return null;
  }
  return item.value;
}

function setDevMemory(key: string, value: string, ttlSeconds: number): void {
  devMemoryStore.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

const DEV_VERSION_FILE = path.join(os.tmpdir(), "gohyred-dev-jobs-version.json");

function readDevVersionFile(): Record<string, string> {
  try {
    if (fs.existsSync(DEV_VERSION_FILE)) {
      return JSON.parse(fs.readFileSync(DEV_VERSION_FILE, "utf-8")) || {};
    }
  } catch {}
  return {};
}

function writeDevVersionFile(key: string, value: string): void {
  try {
    const existing = readDevVersionFile();
    existing[key] = value;
    fs.writeFileSync(DEV_VERSION_FILE, JSON.stringify(existing), "utf-8");
  } catch {}
}

// ─── Dataset Versioning ─────────────────────────────────────────────────────

const VERSION_KEY = "jobs:version";
const SOURCE_VERSION_KEY_PREFIX = "jobs:source-version:";

/**
 * In-process version micro-cache.
 *
 * Every /api/jobs and /api/portal-jobs cache-hit read starts with two Redis
 * GETs (global version + source version) whose only purpose is to build the
 * entry cache key. Against a remote Redis (e.g. Upstash over TLS, ~60 ms per
 * round trip measured) those two GETs dominate the hit latency — and they
 * precede the key build, so they can never be pipelined with the entry GET.
 *
 * The versions ONLY change when a crawler persistence boundary calls
 * bumpJobsVersion()/bumpSourceVersion(). Caching them in-process for a few
 * seconds (a) keeps hit reads at ONE Redis round trip, (b) keeps invalidation
 * correct within VERSION_CACHE_TTL_SECONDS across the version-bumping
 * process, and (c) never affects other serverless instances, whose own
 * micro-caches expire on the same short TTL (worst case: a just-crawled job
 * appears on an instance a few seconds later — bounded, acceptable, and the
 * instance that DID the crawl sees it immediately because bump*() refreshes
 * the local cache synchronously).
 */
const VERSION_CACHE_TTL_SECONDS = 5;
const versionMicroCache = new Map<string, { value: string; expiresAt: number }>();

function readVersionMicroCache(key: string): string | null {
  const hit = versionMicroCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    versionMicroCache.delete(key);
    return null;
  }
  return hit.value;
}

function writeVersionMicroCache(key: string, value: string): void {
  versionMicroCache.set(key, { value, expiresAt: Date.now() + VERSION_CACHE_TTL_SECONDS * 1000 });
}

export async function getJobsVersion(): Promise<string> {
  const cached = readVersionMicroCache(VERSION_KEY);
  if (cached !== null) return cached;
  const redis = getRedisClient();
  if (!redis) {
    const fileVersions = readDevVersionFile();
    const memV = parseInt(getDevMemory(VERSION_KEY) || "0", 10);
    const fileV = parseInt(fileVersions[VERSION_KEY] || "0", 10);
    const resolved = String(Math.max(memV, fileV));
    writeVersionMicroCache(VERSION_KEY, resolved);
    return resolved;
  }
  try {
    const v = await redis.get(VERSION_KEY);
    const resolved = v || "0";
    writeVersionMicroCache(VERSION_KEY, resolved);
    return resolved;
  } catch {
    incMetric("redisError");
    return getDevMemory(VERSION_KEY) || "0";
  }
}

export async function bumpJobsVersion(): Promise<string> {
  const redis = getRedisClient();
  if (!redis) {
    const fileVersions = readDevVersionFile();
    const memV = parseInt(getDevMemory(VERSION_KEY) || "0", 10);
    const fileV = parseInt(fileVersions[VERSION_KEY] || "0", 10);
    const curr = Math.max(memV, fileV) + 1;
    writeDevVersionFile(VERSION_KEY, String(curr));
    writeVersionMicroCache(VERSION_KEY, String(curr));
    setDevMemory(VERSION_KEY, String(curr), 86400 * 30);
    return String(curr);
  }
  try {
    const v = await redis.incr(VERSION_KEY);
    const next = String(v);
    // Refresh the local micro-cache synchronously with the bump so the
    // process that invalidated can never read back its own stale version.
    writeVersionMicroCache(VERSION_KEY, next);
    return next;
  } catch {
    incMetric("redisError");
    return "0";
  }
}

export async function getSourceVersion(source: string): Promise<string> {
  const key = `${SOURCE_VERSION_KEY_PREFIX}${source}`;
  const cached = readVersionMicroCache(key);
  if (cached !== null) return cached;
  const redis = getRedisClient();
  if (!redis) {
    const fileVersions = readDevVersionFile();
    const memV = parseInt(getDevMemory(key) || "0", 10);
    const fileV = parseInt(fileVersions[key] || "0", 10);
    const resolved = String(Math.max(memV, fileV));
    writeVersionMicroCache(key, resolved);
    return resolved;
  }
  try {
    const v = await redis.get(key);
    const resolved = v || "0";
    writeVersionMicroCache(key, resolved);
    return resolved;
  } catch {
    incMetric("redisError");
    return getDevMemory(key) || "0";
  }
}

export async function bumpSourceVersion(source: string): Promise<string> {
  const redis = getRedisClient();
  const key = `${SOURCE_VERSION_KEY_PREFIX}${source}`;
  if (!redis) {
    const fileVersions = readDevVersionFile();
    const memV = parseInt(getDevMemory(key) || "0", 10);
    const fileV = parseInt(fileVersions[key] || "0", 10);
    const curr = Math.max(memV, fileV) + 1;
    writeDevVersionFile(key, String(curr));
    writeVersionMicroCache(key, String(curr));
    setDevMemory(key, String(curr), 86400 * 30);
    return String(curr);
  }
  try {
    const v = await redis.incr(key);
    const next = String(v);
    // Same synchronous refresh contract as bumpJobsVersion().
    writeVersionMicroCache(key, next);
    return next;
  } catch {
    incMetric("redisError");
    return "0";
  }
}

/**
 * Centralized cache-version invalidation.
 *
 * Call ONCE after a crawl/persistence operation has committed actual DB
 * mutations (inserts, updates, reactivations, deactivations, deletions).
 *
 * Guarantees:
 *  - Exactly ONE global `jobs:version` INCR per call — never per job/page/provider.
 *  - Old Redis `jobs:*` entries are left untouched (no DELETE, no KEYS scan);
 *    the next /api/jobs read builds a key with the new version and simply
 *    misses the old entries.
 *  - Source-versions are bumped only for the datasets actually mutated,
 *    preserving the existing careers/portals/source semantics.
 *  - No-op when no mutation flags are provided.
 */
export async function invalidateJobsCacheAfterMutation(
  params: {
    /** Careers dataset mutated → bump jobs:source-version:careers */
    careers?: boolean;
    /** Portal datasets mutated → bump jobs:source-version:portals */
    portals?: boolean;
    /** Specific portal sources mutated → bump their per-source versions */
    portalSources?: string[];
  } = {}
): Promise<void> {
  const { careers = false, portals = false, portalSources = [] } = params;
  const sourceSet = new Set<string>();
  for (const portal of portalSources) {
    if (portal && portal.trim()) sourceSet.add(portal.trim());
  }
  if (!careers && !portals && sourceSet.size === 0) return;

  try {
    await bumpJobsVersion();
    if (careers) {
      await bumpSourceVersion("careers");
      // The public /api/company-careers endpoint serves its `totalFound` from
      // this 5-minute shared count (src/lib/pipeline.ts). Drop it on a careers
      // mutation so a crawl is reflected immediately instead of after the TTL.
      const { delCache } = await import("@/lib/server-cache");
      await delCache(ACTIVE_CAREERS_COUNT_CACHE_KEY);
    }
    if (portals) {
      await bumpSourceVersion("portals");
      const { delCache } = await import("@/lib/server-cache");
      await delCache(PORTAL_COUNTS_CACHE_KEY);
    }
    for (const portal of sourceSet) {
      await bumpSourceVersion(portal);
    }
  } catch (err: any) {
    incMetric("redisError");
    console.warn(`[JobsCache] Cache version invalidation failed:`, err?.message);
  }
}

// ─── Cache Key Normalization ─────────────────────────────────────────────────

const NORM_RE = /[^a-z0-9_\-]/g;
const WS_RE = /\s+/g;

/**
 * Build a normalized, deterministic cache key for a /api/jobs query.
 * Equivalent queries produce identical keys. No user data included.
 */
export function buildJobsCacheKey(params: {
  version: string;
  sourceVersion: string;
  source: string;
  category: string;
  query: string;
  location: string;
  skills: string;
  remote: string;
  jobType: string;
  experience: string;
  datePosted: string;
  department: string;
  sortBy: string;
  order: string;
  page: number;
  limit: number;
  /** Opaque keyset cursor — differentiates continuation pages in the cache. */
  cursor?: string;
}): string {
  // Lightweight normalization — regex is pre-compiled outside the function
  const norm = (s: string) => {
    if (!s) return "_";
    return s.toLowerCase().trim().replace(WS_RE, "_").replace(NORM_RE, "") || "_";
  };
  // Cursor is hashed to a short stable suffix (it can be long base64url).
  const cursorSuffix = params.cursor
    ? `:c${require("crypto").createHash("sha1").update(params.cursor).digest("hex").slice(0, 12)}`
    : "";

  return `${PREFIX}t1:v${params.version}:sv${params.sourceVersion}:${norm(params.source)}:${norm(params.category)}:${norm(params.query)}:${norm(params.location)}:${norm(params.skills)}:${params.remote === "true" ? "r" : "_"}:${norm(params.jobType)}:${norm(params.experience)}:${norm(params.datePosted)}:${norm(params.department)}:${norm(params.sortBy)}:${norm(params.order)}:p${params.page}:l${params.limit}${cursorSuffix}`;
}

/**
 * Build a normalized cache key for COUNT-only caching (no page/limit/sort).
 * This allows reusing the same count when the user navigates between pages
 * or changes sort order with the same filters — the count is filter-dependent,
 * NOT page-dependent and NOT sort-dependent.
 */
export function buildJobsCountCacheKey(params: {
  version: string;
  sourceVersion: string;
  source: string;
  category: string;
  query: string;
  location: string;
  skills: string;
  remote: string;
  jobType: string;
  experience: string;
  datePosted: string;
  department: string;
  postedAfter?: string;
}): string {
  const norm = (s: string) => {
    if (!s) return "_";
    return s.toLowerCase().trim().replace(WS_RE, "_").replace(NORM_RE, "") || "_";
  };
  return `${PREFIX}count:t1:v${params.version}:sv${params.sourceVersion}:${norm(params.source)}:${norm(params.category)}:${norm(params.query)}:${norm(params.location)}:${norm(params.skills)}:${params.remote === "true" ? "r" : "_"}:${norm(params.jobType)}:${norm(params.experience)}:${norm(params.datePosted)}:${norm(params.department)}:${norm(params.postedAfter || "")}`;
}

/** Get cached count for a filter combination. Returns null on miss. */
export async function getCachedCount(key: string): Promise<number | null> {
  const redis = getRedisClient();
  if (!redis) {
    const raw = getDevMemory(key);
    return raw ? (JSON.parse(raw) as number) : null;
  }
  try {
    const raw = await redis.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as number;
  } catch {
    incMetric("redisError");
    const raw = getDevMemory(key);
    return raw ? (JSON.parse(raw) as number) : null;
  }
}

/** Store count for a filter combination. */
export async function setCachedCount(key: string, count: number, ttlSeconds: number = DEFAULT_JOBS_CACHE_TTL_SECONDS): Promise<boolean> {
  const redis = getRedisClient();
  setDevMemory(key, JSON.stringify(count), ttlSeconds);
  if (!redis) return true;
  try {
    await redis.set(key, JSON.stringify(count), "EX", ttlSeconds);
    return true;
  } catch {
    incMetric("redisError");
    return true;
  }
}

// ─── Cache Entry Types ───────────────────────────────────────────────────────

export interface JobsCacheEntry {
  data: any[];
  /** Keyset continuation: true when the fetch saw limit+1 rows. */
  hasNext?: boolean;
  /** Opaque cursor for the next page (null when no next page). */
  nextCursor?: string | null;
  page: number;
  /** @deprecated exact totals removed from the search path — kept optional for rolling deploys */
  total?: number;
  /** @deprecated use hasNext — kept optional for rolling deploys */
  totalPages?: number;
  createdAt: number;
}

// ─── Cache Read/Write ────────────────────────────────────────────────────────

/**
 * Get cached jobs result. Returns null on miss or Redis failure.
 */
export async function getCachedJobs(key: string): Promise<JobsCacheEntry | null> {
  const redis = getRedisClient();
  if (!redis) {
    const raw = getDevMemory(key);
    return raw ? (JSON.parse(raw) as JobsCacheEntry) : null;
  }

  try {
    const raw = await redis.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as JobsCacheEntry;
  } catch (err: any) {
    incMetric("redisError");
    console.warn(`[JobsCache] Read error:`, err.message);
    const raw = getDevMemory(key);
    return raw ? (JSON.parse(raw) as JobsCacheEntry) : null;
  }
}

/**
 * Store jobs result in cache with TTL.
 * Skips if serialized size exceeds MAX_JOBS_CACHE_ENTRY_BYTES.
 * Returns true on success, false on skip or failure.
 */
export async function setCachedJobs(
  key: string,
  entry: JobsCacheEntry,
  ttlSeconds: number = DEFAULT_JOBS_CACHE_TTL_SECONDS
): Promise<boolean> {
  const redis = getRedisClient();
  try {
    const serialized = JSON.stringify(entry);
    const bytes = Buffer.byteLength(serialized, "utf8");

    if (bytes > MAX_JOBS_CACHE_ENTRY_BYTES) {
      incMetric("writeSkipped");
      console.warn(`[JobsCache] Entry too large (${bytes} B), skipping`);
      return false;
    }

    setDevMemory(key, serialized, ttlSeconds);
    if (!redis) return true;

    await redis.set(key, serialized, "EX", ttlSeconds);
    return true;
  } catch (err: any) {
    incMetric("redisError");
    console.warn(`[JobsCache] Write error:`, err.message);
    return false;
  }
}

// ─── Distributed Single-Flight / Stampede Protection ─────────────────────────

/**
 * Try to acquire a single-flight lock for a cache key.
 * Uses Redis SETNX for atomic distributed locking.
 *
 * On success: returns { acquired: true } — caller should do DB refresh.
 * On contention: returns { acquired: false } — caller should WAIT and re-read cache.
 * On Redis failure: returns { acquired: true } — safe fallback to DB.
 */
export async function trySingleFlightLock(key: string): Promise<{ acquired: boolean; lockKey: string }> {
  const redis = getRedisClient();
  const lockKey = `${key}:lock`;

  if (!redis) return { acquired: true, lockKey };

  try {
    const acquired = await redis.set(lockKey, "1", "EX", SINGLE_FLIGHT_LOCK_TTL, "NX");
    if (acquired === "OK") {
      incMetric("lockAcquired");
      return { acquired: true, lockKey };
    }
    incMetric("lockContended");
    return { acquired: false, lockKey };
  } catch {
    incMetric("redisError");
    // Redis failure → safe fallback: let this instance do the DB query
    return { acquired: true, lockKey };
  }
}

/**
 * Release a single-flight lock.
 */
export async function releaseSingleFlightLock(lockKey: string): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    await redis.del(lockKey);
  } catch {}
}

/**
 * Wait for a single-flight lock holder to finish by polling the cache key.
 * Returns the cached entry if the lock holder populated it, or null on timeout.
 *
 * This prevents 100 concurrent MISS requests from all hitting the DB:
 * - Request 1 acquires lock → does DB query → writes cache → releases lock
 * - Requests 2-100 see lock → wait → re-read cache → get result
 */
export async function waitForSingleFlight(
  key: string,
  lockKey: string,
  maxWaitMs: number = 25000
): Promise<JobsCacheEntry | null> {
  const redis = getRedisClient();
  if (!redis) return null;

  const start = Date.now();
  const pollInterval = 100; // ms

  while (Date.now() - start < maxWaitMs) {
    // Check if lock is still held
    const lockExists = await redis.exists(lockKey).catch(() => true);
    if (!lockExists) {
      // Lock released — try reading the cache
      const entry = await getCachedJobs(key);
      if (entry) return entry;
      // Lock released but no cache entry — lock holder failed
      return null;
    }
    // Wait before polling again
    await new Promise((r) => setTimeout(r, pollInterval));
  }

  // Timeout — lock holder took too long, fall back
  return null;
}

// ─── Pre-warming ─────────────────────────────────────────────────────────────

/**
 * Pre-warm a small set of valuable cache keys after a dataset refresh.
 * Bounded: only warms Careers default page 1 + page 2.
 */
export async function prewarmJobsCache(
  fetchFn: (params: Record<string, string>) => Promise<{ data: any[]; total: number; totalPages: number }>
): Promise<{ warmed: number; skipped: number }> {
  const version = await getJobsVersion();
  const sourceVersion = await getSourceVersion("careers");

  const warmupQueries = [
    { source: "careers", category: "COMPANY_CAREER", sortBy: "latest", order: "desc", page: "1", limit: "20" },
    { source: "careers", category: "COMPANY_CAREER", sortBy: "latest", order: "desc", page: "2", limit: "20" },
  ];

  let warmed = 0;
  let skipped = 0;

  for (const q of warmupQueries) {
    const key = buildJobsCacheKey({
      version, sourceVersion,
      source: q.source, category: q.category,
      query: "", location: "", skills: "", remote: "",
      jobType: "", experience: "", datePosted: "", department: "",
      sortBy: q.sortBy, order: q.order,
      page: parseInt(q.page), limit: parseInt(q.limit),
    });

    const existing = await getCachedJobs(key);
    if (existing) { skipped++; continue; }

    try {
      const result = await fetchFn(q);
      const entry: JobsCacheEntry = {
        data: result.data, total: result.total,
        page: parseInt(q.page), totalPages: result.totalPages,
        createdAt: Date.now(),
      };
      if (await setCachedJobs(key, entry)) warmed++;
      else skipped++;
    } catch {
      skipped++;
    }
  }

  return { warmed, skipped };
}

// ─── Cache Stats ─────────────────────────────────────────────────────────────

export async function getJobsCacheStats(): Promise<{
  version: string;
  redisConnected: boolean;
  metrics: CacheMetrics & { hitRate: string };
}> {
  const redis = getRedisClient();
  return {
    version: await getJobsVersion(),
    redisConnected: !!redis,
    metrics: getAndResetMetrics(),
  };
}
