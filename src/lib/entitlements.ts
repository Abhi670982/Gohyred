import { prisma } from './prisma';
import { getCurrentSubscription } from './subscription';

export const FREE_JOB_VISIT_LIMIT = 50;

/**
 * Checks if a user is allowed to access more jobs.
 * Pro users have unlimited access.
 * Free users are capped at 50 job visits per day (allows multiple clicks on same job).
 */
export async function checkJobVisitEntitlement(userId: string, jobId: string): Promise<{
  allowed: boolean;
  code?: string;
  message?: string;
  currentCount: number;
  limit: number | null;
}> {
  // Validate inputs
  if (!userId || !jobId) {
    return {
      allowed: false,
      code: "INVALID_PARAMETERS",
      message: "User ID and Job ID are required",
      currentCount: 0,
      limit: FREE_JOB_VISIT_LIMIT
    };
  }

  try {
    const sub = await getCurrentSubscription(userId);
    if (sub.isPro) {
      return { allowed: true, currentCount: 0, limit: null };
    }

    // Get current date in Asia/Kolkata timezone
    const kolkataTime = new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" });
    const today = new Date(kolkataTime);
    const usageDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    // Count total job visits today (including multiple visits to same job)
    const currentCount = await prisma.userJobVisitLog.count({
      where: { userId, usageDate }
    });

    if (currentCount >= FREE_JOB_VISIT_LIMIT) {
      return {
        allowed: false,
        code: "FREE_JOB_LIMIT_REACHED",
        message: "You've reached your 50-job daily limit. Upgrade to Pro to access unlimited jobs.",
        currentCount,
        limit: FREE_JOB_VISIT_LIMIT
      };
    }

    // Always log the visit (even if it's the same job clicked multiple times)
    await prisma.userJobVisitLog.create({
      data: { userId, jobId, usageDate }
    });

    return {
      allowed: true,
      currentCount: currentCount + 1,
      limit: FREE_JOB_VISIT_LIMIT
    };
  } catch (error) {
    console.error('[checkJobVisitEntitlement] Error:', error);
    // On error, allow access but don't track (fail open for better UX)
    return {
      allowed: true,
      currentCount: 0,
      limit: FREE_JOB_VISIT_LIMIT
    };
  }
}


export const FREE_DAILY_SEARCH_LIMIT = 2;

export async function checkSearchEntitlement(userId: string, searchHash: string, isDefaultSearch: boolean = false): Promise<{
  allowed: boolean;
  code?: string;
}> {
  if (isDefaultSearch) return { allowed: true };

  const sub = await getCurrentSubscription(userId);
  if (sub.isPro) return { allowed: true };

  const kolkataTime = new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" });
  const today = new Date(kolkataTime);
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
