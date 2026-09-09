/**
 * Match My Skills — Production Cache Architecture
 *
 * Uses Redis (via existing getRedisClient) for shared, cross-instance caching.
 * No large in-memory Maps — all state lives in Redis.
 *
 * LEVEL 1: Department Candidate Cache (shared, 10-hour TTL)
 *   Stores compact candidate IDs + minimal signals per department
 *
 * LEVEL 2: Personalized Result Cache (user-isolated, 10-hour TTL)
 *   Stores top 50 lightweight response objects per user+skills combo
 *
 * SKILL INDEX: Inverted skill → job IDs mapping in Redis
 *   Enables cheap candidate retrieval without full DB scan
 *
 * DATASET VERSIONING: Cache keys include a version stamp
 *   Invalidates all caches when jobs materially change
 */

import { getRedisClient } from "./redis";
import crypto from "crypto";

// ─── Constants ───────────────────────────────────────────────────────────────

/** 10 hours in seconds for Redis TTL */
export const CACHE_TTL_SECONDS = 10 * 60 * 60; // 36000s

/** Maximum candidates for detailed scoring */
export const MAX_DETAILED_MATCH_CANDIDATES = 500;

/** Maximum response jobs */
export const MAX_RESPONSE_JOBS = 50;

/** Redis key prefixes */
const PREFIX = "match:";
const DEPT_KEY = `${PREFIX}dept:`;
const RESULT_KEY = `${PREFIX}result:`;
const SKILL_INDEX_KEY = `${PREFIX}skill:`;
const VERSION_KEY = `${PREFIX}version`;
const INFLIGHT_KEY = `${PREFIX}inflight:`;

// ─── Dataset Versioning ─────────────────────────────────────────────────────

/**
 * Get the current dataset version. This is a monotonically increasing counter
 * stored in Redis. When jobs materially change (insert/update/delete/expiry),
 * the version is bumped, automatically invalidating all cached data.
 */
export async function getDatasetVersion(): Promise<string> {
  const redis = getRedisClient();
  if (!redis) return "0";
  try {
    const v = await redis.get(VERSION_KEY);
    return v || "0";
  } catch {
    return "0";
  }
}

/**
 * Bump the dataset version. Call this when jobs materially change.
 * Safe to call multiple times — only increments once per invocation.
 */
export async function bumpDatasetVersion(): Promise<string> {
  const redis = getRedisClient();
  if (!redis) return "0";
  try {
    const v = await redis.incr(VERSION_KEY);
    return String(v);
  } catch {
    return "0";
  }
}

// ─── Compact Candidate Representation ───────────────────────────────────────

/**
 * Ultra-compact candidate stored in Redis department cache.
 * Contains only what the skill-index retrieval + detailed matching needs.
 * No descriptions, requirements, or heavy fields.
 */
export interface CompactCandidate {
  /** Job ID */
  id: string;
  /** Normalized department */
  dept: string;
  /** Normalized skill tokens (lowercased, deduplicated) */
  skills: string[];
  /** Role/title tokens for role-based matching */
  roleTokens: string[];
  /** Experience level bucket */
  exp: string;
  /** Job type */
  type: string;
  /** Remote flag */
  remote: boolean;
  /** postedAtDate as epoch ms (0 if null) */
  posted: number;
  /** Category */
  cat: string;
}

/**
 * Minimal job display data for the final response.
 * Only fields consumed by the Match My Skills UI card.
 */
export interface LightweightJob {
  _id: string;
  title: string;
  company: string;
  companyLogo: string;
  companyColor: string;
  location: string | null;
  locationType: string;
  experience: string | null;
  experienceLevel: string | null;
  type: string;
  skills: string[];
  salary: string | null;
  salaryMin: number;
  salaryMax: number;
  postedAt: string;
  postedAtDate: string | null;
  description: string | null;
  requirements: string[];
  featured: boolean;
  category: string;
  source: string | null;
  sourceCategory: string | null;
  applyUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

// ─── Helper: Normalize skills to compact tokens ─────────────────────────────

export function normalizeSkillTokens(skills: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const s of skills) {
    const norm = s.toLowerCase().trim().replace(/[^a-z0-9+.#]/g, "");
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      result.push(norm);
    }
  }
  return result;
}

export function normalizeRoleTokens(title: string): string[] {
  if (!title) return [];
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 2);
  return [...new Set(words)];
}

// ─── Level 1: Department Candidate Cache (Redis) ────────────────────────────

function deptCacheKey(department: string, version: string): string {
  return `${DEPT_KEY}${department}:v${version}`;
}

/**
 * Get cached department candidates from Redis.
 * Returns null on cache miss or if Redis is unavailable.
 */
export async function getDepartmentCandidates(
  department: string,
): Promise<CompactCandidate[] | null> {
  const redis = getRedisClient();
  if (!redis) return null;

  const version = await getDatasetVersion();
  const key = deptCacheKey(department, version);

  try {
    const data = await redis.get(key);
    if (!data) return null;
    return JSON.parse(data) as CompactCandidate[];
  } catch {
    return null;
  }
}

/**
 * Store department candidates in Redis with 10-hour TTL.
 */
export async function setDepartmentCandidates(
  department: string,
  candidates: CompactCandidate[],
): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;

  const version = await getDatasetVersion();
  const key = deptCacheKey(department, version);

  try {
    await redis.set(key, JSON.stringify(candidates), "EX", CACHE_TTL_SECONDS);
  } catch (err: any) {
    console.warn(
      `[MatchCache] Failed to store dept cache for ${department}:`,
      err.message,
    );
  }
}

// ─── Level 2: Personalized Result Cache (Redis) ─────────────────────────────

function resultCacheKey(
  userId: string,
  skillHash: string,
  department: string,
  version: string,
): string {
  return `${RESULT_KEY}${userId}:${skillHash}:${department}:v${version}`;
}

function computeSkillHash(skills: string[]): string {
  const sorted = skills
    .map((s) => s.toLowerCase().trim())
    .sort()
    .join("|");
  return crypto
    .createHash("sha256")
    .update(sorted)
    .digest("hex")
    .slice(0, 16);
}

export interface CachedMatchResult {
  job: LightweightJob;
  matchScore: number;
  _matchMeta: {
    skillScore: number;
    semanticScore: number;
    roleScore: number;
    experienceScore: number;
    preferredScore: number;
    matchedSkills: Array<{ jobSkill: string; userSkill: string; type: string }>;
    relatedSkills: Array<{
      userSkill: string;
      jobSkill: string;
      relationship: string;
    }>;
    missingRequiredSkills: string[];
    missingPreferredSkills: string[];
    reason: string;
  };
}

/**
 * Get cached personalized results from Redis.
 */
export async function getCachedResults(
  userId: string,
  skills: string[],
  department: string,
): Promise<{ results: CachedMatchResult[]; matchedCount: number } | null> {
  const redis = getRedisClient();
  if (!redis) return null;

  const version = await getDatasetVersion();
  const skillHash = computeSkillHash(skills);
  const key = resultCacheKey(userId, skillHash, department, version);

  try {
    const data = await redis.get(key);
    if (!data) return null;
    return JSON.parse(data) as {
      results: CachedMatchResult[];
      matchedCount: number;
    };
  } catch {
    return null;
  }
}

/**
 * Store personalized results in Redis with 10-hour TTL.
 */
export async function setCachedResults(
  userId: string,
  skills: string[],
  department: string,
  results: CachedMatchResult[],
  matchedCount: number,
): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;

  const version = await getDatasetVersion();
  const skillHash = computeSkillHash(skills);
  const key = resultCacheKey(userId, skillHash, department, version);

  try {
    await redis.set(
      key,
      JSON.stringify({ results, matchedCount }),
      "EX",
      CACHE_TTL_SECONDS,
    );
  } catch (err: any) {
    console.warn(
      `[MatchCache] Failed to store result cache for ${userId}:`,
      err.message,
    );
  }
}

// ─── Skill-Based Inverted Index (Redis) ─────────────────────────────────────

/**
 * Build the skill-based inverted index in Redis.
 * Maps each normalized skill to a set of job IDs that have that skill.
 *
 * Called during job ingestion or on-demand cache rebuild.
 * Uses Redis SETs for O(1) membership testing.
 */
export async function buildSkillIndex(
  candidates: CompactCandidate[],
): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;

  const version = await getDatasetVersion();
  const pipeline = redis.pipeline();

  // Clear old index for this version
  const existingKeys = await redis.keys(`${SKILL_INDEX_KEY}*`);
  if (existingKeys.length > 0) {
    pipeline.del(...existingKeys);
  }

  // Build inverted index: skill → set of job IDs
  const skillToJobs = new Map<string, Set<string>>();
  const deptToJobs = new Map<string, Set<string>>();

  for (const c of candidates) {
    // Skill index
    for (const skill of c.skills) {
      if (!skillToJobs.has(skill)) skillToJobs.set(skill, new Set());
      skillToJobs.get(skill)!.add(c.id);
    }

    // Department index
    if (!deptToJobs.has(c.dept)) deptToJobs.set(c.dept, new Set());
    deptToJobs.get(c.dept)!.add(c.id);
  }

  // Write skill index to Redis
  for (const [skill, jobIds] of skillToJobs) {
    const key = `${SKILL_INDEX_KEY}skill:${skill}:v${version}`;
    pipeline.sadd(key, ...Array.from(jobIds));
    pipeline.expire(key, CACHE_TTL_SECONDS);
  }

  // Write department index to Redis
  for (const [dept, jobIds] of deptToJobs) {
    const key = `${SKILL_INDEX_KEY}dept:${dept}:v${version}`;
    pipeline.sadd(key, ...Array.from(jobIds));
    pipeline.expire(key, CACHE_TTL_SECONDS);
  }

  // Store total candidate count for diagnostics
  pipeline.set(
    `${SKILL_INDEX_KEY}meta:v${version}`,
    JSON.stringify({
      totalCandidates: candidates.length,
      skillCount: skillToJobs.size,
      deptCount: deptToJobs.size,
      builtAt: Date.now(),
    }),
    "EX",
    CACHE_TTL_SECONDS,
  );

  try {
    await pipeline.exec();
    console.log(
      `[MatchCache] Skill index built: ${skillToJobs.size} skills, ${deptToJobs.size} depts, ${candidates.length} candidates`,
    );
  } catch (err: any) {
    console.warn(`[MatchCache] Skill index build failed:`, err.message);
  }
}

/**
 * Retrieve candidate job IDs matching a set of user skills via the inverted index.
 * Uses Redis SUNION for efficient union of skill-matched job sets.
 * Returns job IDs sorted by recency (most recent first).
 */
export async function retrieveCandidatesBySkills(
  userSkills: string[],
  department: string,
): Promise<string[]> {
  const redis = getRedisClient();
  if (!redis) return [];

  const version = await getDatasetVersion();

  // Get department-matched job IDs
  const deptKey = `${SKILL_INDEX_KEY}dept:${department}:v${version}`;
  const deptJobIds = await redis.smembers(deptKey);
  if (deptJobIds.length === 0) return [];

  // Get skill-matched job IDs (union of all user skills)
  const skillKeys = userSkills.map(
    (s) => `${SKILL_INDEX_KEY}skill:${s.toLowerCase().trim()}:v${version}`,
  );

  // Use Redis SUNION to get union of all skill-matched job IDs
  // Then intersect with department-matched IDs
  const tempKey = `${SKILL_INDEX_KEY}temp:${Date.now()}`;

  try {
    if (skillKeys.length > 0) {
      await redis.sunionstore(tempKey, ...skillKeys);
      await redis.expire(tempKey, 60); // Short-lived temp key

      // Intersect skill-matched with department-matched
      const matchedIds = await redis.sinter(tempKey, deptKey);
      await redis.del(tempKey);
      return matchedIds;
    } else {
      // No skills specified — return all department candidates
      return deptJobIds;
    }
  } catch (err: any) {
    console.warn(`[MatchCache] Skill retrieval failed:`, err.message);
    try {
      await redis.del(tempKey);
    } catch {}
    return [];
  }
}

// ─── In-Flight Computation Deduplication (Redis) ────────────────────────────

/**
 * Try to register an in-flight computation in Redis.
 * Uses Redis SETNX for atomic single-flight.
 * Returns true if this instance won the race (should compute).
 * Returns false if another instance is already computing.
 */
export async function tryInflightLock(
  userId: string,
  skills: string[],
  department: string,
): Promise<{ acquired: boolean; key: string }> {
  const redis = getRedisClient();
  const skillHash = computeSkillHash(skills);
  const key = `${INFLIGHT_KEY}${userId}:${skillHash}:${department}`;

  if (!redis) return { acquired: true, key };

  try {
    const acquired = await redis.set(key, "1", "EX", 30, "NX"); // 30s lock
    return { acquired: acquired === "OK", key };
  } catch {
    return { acquired: true, key };
  }
}

/**
 * Release an in-flight computation lock.
 */
export async function releaseInflightLock(key: string): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    await redis.del(key);
  } catch {}
}

// ─── Cache Stats ────────────────────────────────────────────────────────────

export async function getCacheStats(): Promise<{
  version: string;
  redisConnected: boolean;
}> {
  const redis = getRedisClient();
  return {
    version: await getDatasetVersion(),
    redisConnected: !!redis,
  };
}

/**
 * Clear all match caches for a specific user.
 */
export async function clearUserCache(userId: string): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    const keys = await redis.keys(`${RESULT_KEY}${userId}:*`);
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  } catch {}
}

/**
 * Clear all match caches (admin operation).
 */
export async function clearAllCaches(): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    const keys = await redis.keys(`${PREFIX}*`);
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  } catch {}
}
