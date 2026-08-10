import { prisma } from './prisma';
import { getCurrentSubscription } from './subscription';

export const FREE_APPLICATION_LIMIT = 50;

/**
 * Checks if a user is allowed to apply to/access more jobs.
 * Pro users have unlimited access.
 * Free users are capped at 50 total applications.
 */
export async function checkApplicationEntitlement(userId: string): Promise<{
  allowed: boolean;
  code?: string;
  message?: string;
  currentCount: number;
  limit: number | null;
}> {
  const sub = await getCurrentSubscription(userId);
  if (sub.isPro) {
    return { allowed: true, currentCount: 0, limit: null };
  }

  // Count existing applications for this user across all sources
  const currentCount = await prisma.application.count({
    where: { userId }
  });

  if (currentCount >= FREE_APPLICATION_LIMIT) {
    return {
      allowed: false,
      code: "FREE_JOB_LIMIT_REACHED",
      message: "You've reached your 50-job Free limit. Upgrade to Pro to access and apply to unlimited jobs.",
      currentCount,
      limit: FREE_APPLICATION_LIMIT
    };
  }

  return {
    allowed: true,
    currentCount,
    limit: FREE_APPLICATION_LIMIT
  };
}


export const FREE_DAILY_SEARCH_LIMIT = 2;

export async function checkSearchEntitlement(userId: string, searchHash: string): Promise<{
  allowed: boolean;
  code?: string;
}> {
  const sub = await getCurrentSubscription(userId);
  if (sub.isPro) return { allowed: true };

  const today = new Date();
  const usageDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  // Check if this exact hash was already searched today (pagination/refresh)
  const existing = await prisma.userSearchLog.findFirst({
    where: { userId, usageDate, searchHash }
  });
  if (existing) return { allowed: true };

  // Count distinct searches today
  const count = await prisma.userSearchLog.count({
    where: { userId, usageDate }
  });

  if (count >= FREE_DAILY_SEARCH_LIMIT) {
    return { allowed: false, code: "FREE_SEARCH_LIMIT_REACHED" };
  }

  // Log the new search
  await prisma.userSearchLog.create({
    data: { userId, searchHash, usageDate }
  });

  return { allowed: true };
}
