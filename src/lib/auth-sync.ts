/**
 * auth-sync.ts
 *
 * Resolves the application user for the current Clerk session.
 *
 * This module is intentionally THIN. All identity decisions — verification,
 * normalization, disposable-domain screening, account linking, mirror writes —
 * live in `src/lib/security/identity.ts`, which is the single place allowed to
 * create or update a `User` row from an identity claim.
 *
 * Authorization freshness: the resolved identity is cached for
 * `AUTHZ_CACHE_TTL_SECONDS` (default 300s, same cadence as before the audit).
 * Cache entries are keyed by the Clerk user id and are invalidated on
 * suspension / role change (see `invalidateAuthzCache`), so a revoked
 * privilege cannot outlive the cache by more than that window.
 */

import { cache } from "react";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "./prisma";
import { syncUserFromIdentity, type SyncOutcome } from "./security/identity";

const DEFAULT_AUTHZ_CACHE_TTL_SECONDS = 300;

function authzCacheTtlSeconds(): number {
  const parsed = parseInt(process.env.AUTHZ_CACHE_TTL_SECONDS || "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_AUTHZ_CACHE_TTL_SECONDS;
}

/** Local mirror of the cache key so it can be invalidated deterministically. */
const authzCacheKeys = new Set<string>();

function authzCacheKey(clerkId: string): string {
  return `gohyred:user:${clerkId}`;
}

/**
 * Drop the cached authorization snapshot for one user (or for everyone when no
 * id is given). Called after suspension, reinstatement, role change, email
 * change and account deletion.
 */
export async function invalidateAuthzCache(userIdOrClerkId?: string | null): Promise<void> {
  if (!userIdOrClerkId) {
    for (const key of authzCacheKeys) await deleteCacheEntry(key);
    authzCacheKeys.clear();
    return;
  }
  await deleteCacheEntry(authzCacheKey(userIdOrClerkId));
}

async function deleteCacheEntry(key: string): Promise<void> {
  try {
    const { delCache } = await import("./server-cache");
    await delCache(key);
  } catch {
    // Cache invalidation is best-effort; correctness is bounded by the TTL.
  }
}

async function readCache<T>(key: string): Promise<T | null> {
  try {
    const { getCache } = await import("./server-cache");
    return (await getCache<T>(key)) ?? null;
  } catch {
    return null;
  }
}

async function writeCache(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  try {
    const { setCache } = await import("./server-cache");
    await setCache(key, value, ttlSeconds);
  } catch {
    // best-effort
  }
}

/**
 * The authorization snapshot every route handler receives. Cached entries are
 * JSON round-tripped, so `createdAt`/`updatedAt` may come back as ISO strings
 * for a cache hit — the shape is what callers rely on, not the Date-ness.
 */
export type ResolvedUser = {
  id: string;
  clerkId: string | null;
  fullName: string;
  email: string;
  emailNormalized: string | null;
  profileImage: string | null;
  role: string;
  status: string;
  welcomeEmailSent: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
  _id: string;
  _isNewUser: boolean;
};

export const getOrCreateMongoUser = cache(async (): Promise<ResolvedUser | null> => {
  let clerkId: string | null = null;
  try {
    const authData = await auth();
    clerkId = authData?.userId || null;
  } catch (authError) {
    console.warn("[Auth Sync] Clerk auth() failed or is not configured:", authError);
    return null;
  }

  // Strictly enforce authentication: no mock/guest/seed fallback user.
  if (!clerkId) return null;

  const key = authzCacheKey(clerkId);
  const cached = await readCache<ResolvedUser>(key);
  if (cached?.id) {
    authzCacheKeys.add(key);
    return cached;
  }

  const outcome: SyncOutcome = await syncUserFromIdentity({ req: null });
  if (outcome.status !== "ok") {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: outcome.userId },
    select: {
      id: true,
      clerkId: true,
      fullName: true,
      email: true,
      emailNormalized: true,
      profileImage: true,
      role: true,
      status: true,
      welcomeEmailSent: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  if (!user) return null;

  const resolved = {
    ...user,
    _id: user.id,
    _isNewUser: outcome.isNew,
  };
  authzCacheKeys.add(key);
  await writeCache(key, resolved, authzCacheTtlSeconds());
  return resolved;
});
