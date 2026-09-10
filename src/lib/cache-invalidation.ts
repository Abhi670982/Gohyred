/**
 * Cache invalidation utilities for user plan/subscription data.
 *
 * After a webhook updates subscription data in the DB, we need to ensure
 * client-side caches are invalidated so the UI reflects the new plan.
 */

/**
 * Invalidate the user plan cache for a given user.
 * This is called from the webhook service after a confirmed subscription change.
 *
 * Note: This runs server-side. The client-side caches (userPlanStatusCache,
 * userPlanCurrentCache in api-helper.ts) are invalidated via:
 * 1. The success page polling mechanism
 * 2. The profile_updated window event
 * 3. TTL expiration (5 minutes)
 */
import { prisma } from './prisma';

export async function invalidateUserPlanCache(clerkUserId?: string, email?: string): Promise<void> {
  const identifier = clerkUserId || email || 'unknown';
  console.log(`[Cache Invalidation] Plan cache invalidated for user: ${identifier}`);

  const { getRedisClient } = await import("./redis");
  const redis = getRedisClient();
  if (!redis) return;

  try {
    let user;
    if (clerkUserId) {
      user = await prisma.user.findUnique({ where: { clerkId: clerkUserId } });
    } else if (email) {
      user = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
    }

    if (user) {
      await redis.del(`gohyred:plan:${user.id}`);
      await redis.del(`gohyred:user:${user.clerkId}`);
      await redis.del(`gohyred:profile:${user.id}`);
    }
  } catch (err) {
    console.error("[Cache Invalidation] Failed to clear redis:", err);
  }
}

/**
 * Force-refresh client-side caches by dispatching events.
 * Called from client-side components after successful operations.
 */
export function forceRefreshClientPlanCache(): void {
  if (typeof window === 'undefined') return;

  // Clear sessionStorage cache
  try {
    sessionStorage.removeItem('gohyred_user_plan_id');
    sessionStorage.removeItem('gohyred_is_pro');
  } catch {
    // sessionStorage may not be available
  }

  // Dispatch events to notify components
  window.dispatchEvent(new Event('profile_updated'));
}
