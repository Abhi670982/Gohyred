import { prisma } from "@/lib/prisma";
import { getRedisClient } from "@/lib/redis";

// ─── Cache Keys & TTLs ───────────────────────────────────────────────────────
export const SUGGESTIONS_VOCAB_KEYS = {
  roles: "suggestions:vocab:roles",
  skills: "suggestions:vocab:skills",
} as const;

export const SUGGESTIONS_LOCK_KEYS = {
  roles: "suggestions:lock:roles",
  skills: "suggestions:lock:skills",
} as const;

export const SUGGESTIONS_TTL_SECONDS = {
  roles: 6 * 60 * 60,   // 6 hours (21600s)
  skills: 12 * 60 * 60, // 12 hours (43200s)
} as const;

const LOCK_EXPIRY_SECONDS = 30;

// ─── Local Process Memory Cache (0ms Access) ─────────────────────────────────
interface MemoryCacheEntry {
  data: string[];
  expiresAt: number;
}

const localMemoryCache = new Map<string, MemoryCacheEntry>();
const inFlightRebuilds = new Map<string, Promise<string[]>>();

// ─── Normalization & Cleaning Helpers ────────────────────────────────────────

export function cleanJobTitle(title: string): string {
  let cleaned = title.split(/\||\(|\[| - | – | — |,/)[0].trim();
  cleaned = cleaned.replace(/\s+(job vacancy|vacancy|in|at|for|with)\s+.*$/i, "").trim();

  // Discard single bare terms or informal plurals
  const lower = cleaned.toLowerCase();
  const BARE_TERMS = new Set([
    "frontend", "backend", "fullstack", "full-stack", "software", "web", "mobile",
    "dev", "qa", "data", "ui", "ux", "cloud", "ai", "ml", "developer", "engineer",
    "developers", "engineers"
  ]);
  if (BARE_TERMS.has(lower) || cleaned.length < 3) return "";

  // Replace informal plural "Developers" -> "Developer", "Engineers" -> "Engineer" at end of title
  cleaned = cleaned.replace(/\bDevelopers\b/gi, "Developer").replace(/\bEngineers\b/gi, "Engineer");

  // Title Case formatting
  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

const ROLE_KEYWORDS = [
  "developer", "engineer", "manager", "architect", "designer",
  "tester", "lead", "specialist", "administrator"
];

// ─── Database Rebuild Functions ──────────────────────────────────────────────

async function rebuildRolesVocabularyFromDb(): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ title: string }>>`
    SELECT title 
    FROM jobs 
    WHERE "isActive" = true AND title IS NOT NULL AND trim(title) != ''
    GROUP BY title
    ORDER BY count(*) DESC
    LIMIT 500
  `;

  const cleanedSet = new Set<string>();
  for (const row of rows) {
    if (row.title) {
      const cleaned = cleanJobTitle(row.title);
      if (cleaned) {
        cleanedSet.add(cleaned);
      }
    }
  }

  return Array.from(cleanedSet).sort((a, b) => a.localeCompare(b));
}

async function rebuildSkillsVocabularyFromDb(): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ skill: string }>>`
    SELECT s as skill 
    FROM (
      SELECT unnest(skills) as s 
      FROM jobs 
      WHERE "isActive" = true
    ) t 
    WHERE s IS NOT NULL AND trim(s) != ''
    GROUP BY s
    ORDER BY count(*) DESC
    LIMIT 500
  `;

  const skillSet = new Set<string>();
  for (const row of rows) {
    const raw = row.skill ? row.skill.trim() : "";
    if (raw && !ROLE_KEYWORDS.some((kw) => raw.toLowerCase().includes(kw))) {
      skillSet.add(raw);
    }
  }

  return Array.from(skillSet).sort((a, b) => a.localeCompare(b));
}

// ─── Distributed Single-Flight Rebuild ───────────────────────────────────────

async function rebuildWithLock(category: "roles" | "skills"): Promise<string[]> {
  const cacheKey = SUGGESTIONS_VOCAB_KEYS[category];
  const lockKey = SUGGESTIONS_LOCK_KEYS[category];
  const ttl = SUGGESTIONS_TTL_SECONDS[category];
  const redis = getRedisClient();

  // If Redis is available, use distributed SETNX lock
  if (redis) {
    let lockAcquired = false;
    try {
      const lockRes = await redis.set(lockKey, "1", "EX", LOCK_EXPIRY_SECONDS, "NX");
      lockAcquired = lockRes === "OK";
    } catch (err: any) {
      console.warn(`[Suggestions Cache] Lock acquisition error for ${category}:`, err.message);
    }

    if (lockAcquired) {
      try {
        const freshData = category === "roles"
          ? await rebuildRolesVocabularyFromDb()
          : await rebuildSkillsVocabularyFromDb();

        // Write to Redis with category TTL
        try {
          await redis.set(cacheKey, JSON.stringify(freshData), "EX", ttl);
        } catch (err: any) {
          console.warn(`[Suggestions Cache] Failed to write Redis cache for ${category}:`, err.message);
        }

        // Update local memory cache
        localMemoryCache.set(cacheKey, {
          data: freshData,
          expiresAt: Date.now() + ttl * 1000,
        });

        return freshData;
      } finally {
        try {
          await redis.del(lockKey);
        } catch {}
      }
    } else {
      // Another instance is rebuilding — poll Redis up to 2.5s for result
      for (let i = 0; i < 5; i++) {
        await new Promise((r) => setTimeout(r, 500));
        try {
          const cached = await redis.get(cacheKey);
          if (cached) {
            const parsed = JSON.parse(cached) as string[];
            localMemoryCache.set(cacheKey, {
              data: parsed,
              expiresAt: Date.now() + ttl * 1000,
            });
            return parsed;
          }
        } catch {}
      }
    }
  }

  // Fallback: in-process single-flight deduplication if Redis is unavailable or contended
  let existingPromise = inFlightRebuilds.get(category);
  if (!existingPromise) {
    existingPromise = (async () => {
      try {
        const freshData = category === "roles"
          ? await rebuildRolesVocabularyFromDb()
          : await rebuildSkillsVocabularyFromDb();

        localMemoryCache.set(cacheKey, {
          data: freshData,
          expiresAt: Date.now() + ttl * 1000,
        });

        return freshData;
      } finally {
        inFlightRebuilds.delete(category);
      }
    })();

    inFlightRebuilds.set(category, existingPromise);
  }

  return existingPromise;
}

// ─── Public API: Retrieve Canonical Vocabulary ───────────────────────────────

/**
 * Retrieves the full canonical vocabulary for a category.
 * Follows the strict reliability hierarchy:
 * 1. Process Memory Cache (< 0.1ms)
 * 2. Redis Shared Cache (< 1ms)
 * 3. Database Rebuild with Single-Flight Stampede Protection
 * 4. Fallback (Caller supplies static fallback if DB query errors)
 */
export async function getCanonicalVocabulary(
  category: "roles" | "skills"
): Promise<string[]> {
  const cacheKey = SUGGESTIONS_VOCAB_KEYS[category];
  const now = Date.now();

  // 1. Check local instance memory cache
  const local = localMemoryCache.get(cacheKey);
  if (local && local.expiresAt > now && local.data.length > 0) {
    return local.data;
  }

  // 2. Check Redis shared cache
  const redis = getRedisClient();
  if (redis) {
    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as string[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          localMemoryCache.set(cacheKey, {
            data: parsed,
            expiresAt: now + SUGGESTIONS_TTL_SECONDS[category] * 1000,
          });
          return parsed;
        }
      }
    } catch (err: any) {
      console.warn(`[Suggestions Cache] Redis read error for ${category}:`, err.message);
    }
  }

  // 3. Rebuild from database with stampede protection
  try {
    return await rebuildWithLock(category);
  } catch (err: any) {
    console.error(`[Suggestions Cache] Failed to rebuild ${category} vocabulary:`, err.message);
    // If we have an expired memory cache, return it rather than failing
    if (local && local.data.length > 0) {
      return local.data;
    }
    return [];
  }
}
