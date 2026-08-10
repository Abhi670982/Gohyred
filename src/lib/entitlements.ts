// ============================================================
// lib/entitlements.ts — Centralized Free/Pro Entitlements Module
// ============================================================

import { prisma } from './prisma';
import { getCurrentSubscription } from './subscription';
import { getOrCreateMongoUser } from './auth-sync';

export const FREE_MAX_DAILY_SEARCHES = 2;
export const FREE_MAX_JOB_ACCESS = 50;
export const PRODUCT_TIMEZONE = 'Asia/Kolkata';

/**
 * Get current product date formatted as YYYY-MM-DD in Asia/Kolkata (IST) timezone.
 */
export function getISTDateString(date: Date = new Date()): string {
  const options: Intl.DateTimeFormatOptions = {
    timeZone: PRODUCT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  };
  const formatter = new Intl.DateTimeFormat('en-CA', options); // returns YYYY-MM-DD format
  return formatter.format(date);
}

export interface UserPlanInfo {
  userId: string;
  clerkUserId?: string | null;
  isPro: boolean;
  planId: string;
  status: string;
}

/**
 * Resolve authenticated user plan info server-side strictly from PostgreSQL database.
 */
export async function getUserPlanInfo(userId?: string): Promise<UserPlanInfo | null> {
  let targetUserId = userId;
  let clerkUserId: string | undefined = undefined;

  if (!targetUserId) {
    const user = await getOrCreateMongoUser();
    if (!user) return null;
    targetUserId = user.id;
    clerkUserId = user.clerkId || undefined;
  }

  const sub = await getCurrentSubscription(targetUserId);

  return {
    userId: targetUserId,
    clerkUserId: clerkUserId || undefined,
    isPro: sub.isPro,
    planId: sub.plan,
    status: sub.status,
  };
}

export interface SearchUsageResult {
  allowed: boolean;
  isPro: boolean;
  used: number;
  limit: number | null;
  remaining: number | string;
  code?: string;
  message?: string;
}

/**
 * Get today's search usage for a user without incrementing.
 */
export async function getTodaySearchUsage(userId: string): Promise<number> {
  const todayStr = getISTDateString();
  const record = await prisma.userUsage.findUnique({
    where: {
      userId_featureName_usageDate: {
        userId,
        featureName: 'job-search',
        usageDate: todayStr,
      },
    },
  });
  return record?.usageCount ?? 0;
}

/**
 * Check and atomically increment search credit for a user if initiating a NEW search.
 * Concurrent search safe using Prisma $transaction.
 */
export async function checkAndIncrementSearchLimit(
  userId: string,
  clerkUserId?: string
): Promise<SearchUsageResult> {
  const sub = await getCurrentSubscription(userId);
  if (sub.isPro) {
    return {
      allowed: true,
      isPro: true,
      used: 0,
      limit: null,
      remaining: 'Unlimited',
    };
  }

  const todayStr = getISTDateString();
  const limit = FREE_MAX_DAILY_SEARCHES;

  const result = await prisma.$transaction(async (tx) => {
    const record = await tx.userUsage.findUnique({
      where: {
        userId_featureName_usageDate: {
          userId,
          featureName: 'job-search',
          usageDate: todayStr,
        },
      },
    });

    const currentUsage = record?.usageCount ?? 0;
    if (currentUsage >= limit) {
      return { allowed: false, used: currentUsage };
    }

    await tx.userUsage.upsert({
      where: {
        userId_featureName_usageDate: {
          userId,
          featureName: 'job-search',
          usageDate: todayStr,
        },
      },
      update: {
        usageCount: {
          increment: 1,
        },
      },
      create: {
        userId,
        clerkUserId: clerkUserId || null,
        featureName: 'job-search',
        usageDate: todayStr,
        usageCount: 1,
      },
    });

    return { allowed: true, used: currentUsage + 1 };
  });

  if (!result.allowed) {
    return {
      allowed: false,
      isPro: false,
      used: result.used,
      limit,
      remaining: 0,
      code: 'FREE_SEARCH_LIMIT_REACHED',
      message: "You've used your 2 free searches today. Upgrade to Pro for unlimited searches.",
    };
  }

  return {
    allowed: true,
    isPro: false,
    used: result.used,
    limit,
    remaining: Math.max(0, limit - result.used),
  };
}

export interface JobRangeAccessResult {
  allowed: boolean;
  isPro: boolean;
  maxAccessiblePosition: number | null;
  requestedStart: number;
  requestedEnd: number;
  code?: string;
  message?: string;
}

/**
 * Validate whether requested job range (1-indexed start/end positions) falls within user entitlement.
 */
export function validateJobRangeAccess(
  isPro: boolean,
  startPosition: number, // 1-indexed
  endPosition: number    // 1-indexed
): JobRangeAccessResult {
  if (isPro) {
    return {
      allowed: true,
      isPro: true,
      maxAccessiblePosition: null,
      requestedStart: startPosition,
      requestedEnd: endPosition,
    };
  }

  // Free user check: Start position must not exceed position 50
  if (startPosition > FREE_MAX_JOB_ACCESS) {
    return {
      allowed: false,
      isPro: false,
      maxAccessiblePosition: FREE_MAX_JOB_ACCESS,
      requestedStart: startPosition,
      requestedEnd: endPosition,
      code: 'FREE_JOB_ACCESS_LIMIT_REACHED',
      message: `Free users can access only the first ${FREE_MAX_JOB_ACCESS} jobs. Upgrade to Pro for unlimited access.`,
    };
  }

  return {
    allowed: true,
    isPro: false,
    maxAccessiblePosition: FREE_MAX_JOB_ACCESS,
    requestedStart: startPosition,
    requestedEnd: endPosition,
  };
}
