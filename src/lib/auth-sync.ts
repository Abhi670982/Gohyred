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

import type { NextRequest } from "next/server";

export type AuthErrorCode =
  | "AUTHENTICATION_REQUIRED"
  | "ACCOUNT_SUSPENDED"
  | "IDENTITY_CONFLICT"
  | "EMAIL_VERIFICATION_REQUIRED"
  | "DISPOSABLE_EMAIL_BLOCKED"
  | "IDENTITY_SYNC_ERROR";

export type AuthResolutionResult =
  | { success: true; user: ResolvedUser }
  | {
      success: false;
      error: string;
      code: AuthErrorCode;
      status: 401 | 403 | 409 | 500;
      reason?: string;
    };

const inFlightResolutions = new Map<string, Promise<AuthResolutionResult>>();

async function executeAuthSync(
  clerkId: string,
  key: string,
  options?: { req?: NextRequest | null }
): Promise<AuthResolutionResult> {
  let outcome: SyncOutcome;
  try {
    outcome = await syncUserFromIdentity({ req: options?.req ?? null });
  } catch (syncErr) {
    console.error("[Auth Sync] Unexpected syncUserFromIdentity error:", syncErr);
    return {
      success: false,
      error: "Authentication synchronization error.",
      code: "IDENTITY_SYNC_ERROR",
      status: 500,
    };
  }

  if (outcome.status === "no_identity") {
    return {
      success: false,
      error: "Please sign in or create an account to continue.",
      code: "AUTHENTICATION_REQUIRED",
      status: 401,
    };
  }

  if (outcome.status === "unverified") {
    return {
      success: false,
      error: "Your email address must be verified to continue.",
      code: "EMAIL_VERIFICATION_REQUIRED",
      status: 403,
    };
  }

  if (outcome.status === "disposable_domain") {
    return {
      success: false,
      error: "Disposable email addresses are not permitted.",
      code: "DISPOSABLE_EMAIL_BLOCKED",
      status: 403,
    };
  }

  if (outcome.status === "conflict") {
    return {
      success: false,
      error: "An existing account is already associated with this email address. Please sign in with your original method or contact support.",
      code: "IDENTITY_CONFLICT",
      status: 409,
      reason: outcome.reason,
    };
  }

  if (outcome.status !== "ok") {
    return {
      success: false,
      error: "Authentication synchronization failed.",
      code: "IDENTITY_SYNC_ERROR",
      status: 500,
    };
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

  if (!user) {
    return {
      success: false,
      error: "User record not found.",
      code: "IDENTITY_SYNC_ERROR",
      status: 500,
    };
  }

  if (user.status === "suspended") {
    return {
      success: false,
      error: "This account is suspended.",
      code: "ACCOUNT_SUSPENDED",
      status: 403,
    };
  }

  const resolved: ResolvedUser = {
    ...user,
    _id: user.id,
    _isNewUser: outcome.isNew,
  };
  authzCacheKeys.add(key);
  await writeCache(key, resolved, authzCacheTtlSeconds());
  return { success: true, user: resolved };
}

export const resolveAuthUser = cache(async (options?: { req?: NextRequest | null }): Promise<AuthResolutionResult> => {
  let clerkId: string | null = null;
  try {
    const authData = await auth();
    clerkId = authData?.userId || null;
  } catch (authError) {
    console.warn("[Auth Sync] Clerk auth() failed or is not configured:", authError);
    return {
      success: false,
      error: "Please sign in or create an account to continue.",
      code: "AUTHENTICATION_REQUIRED",
      status: 401,
    };
  }

  // Strictly enforce authentication: no mock/guest/seed fallback user.
  if (!clerkId) {
    return {
      success: false,
      error: "Please sign in or create an account to continue.",
      code: "AUTHENTICATION_REQUIRED",
      status: 401,
    };
  }

  const key = authzCacheKey(clerkId);
  const cached = await readCache<ResolvedUser>(key);
  if (cached?.id) {
    if (cached.status === "suspended") {
      return {
        success: false,
        error: "This account is suspended.",
        code: "ACCOUNT_SUSPENDED",
        status: 403,
      };
    }
    authzCacheKeys.add(key);
    return { success: true, user: cached };
  }

  // Deduplicate concurrent in-flight syncs for this clerkId to avoid parallel Clerk HTTPS round-trips
  const inFlight = inFlightResolutions.get(clerkId);
  if (inFlight) {
    return await inFlight;
  }

  const resolutionPromise = (async () => {
    try {
      return await executeAuthSync(clerkId!, key, options);
    } finally {
      inFlightResolutions.delete(clerkId!);
    }
  })();

  inFlightResolutions.set(clerkId, resolutionPromise);
  return await resolutionPromise;
});

export const getOrCreateMongoUser = cache(async (): Promise<ResolvedUser | null> => {
  const result = await resolveAuthUser();
  return result.success ? result.user : null;
});
