// ============================================================
// lib/subscription.ts — Subscription Utility Functions
// ============================================================

import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import type { PlanId, SubscriptionInfo, FeatureGateResult, AIUsageInfo } from '@/types/subscription';
import { prisma } from './prisma';
import { getOrCreateMongoUser } from './auth-sync';
import { usageService } from './usageService';
import { getRedisClient } from './redis';

const DEFAULT_FREE_SUBSCRIPTION: SubscriptionInfo = {
  planId: 'free',
  status: 'active',
  interval: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  paymentProvider: null,
  customerId: null,
  providerSubscriptionId: null,
};

export const getCurrentPlan = cache(async (userId?: string): Promise<SubscriptionInfo> => {
  let targetUserId: string;
  if (userId) {
    targetUserId = userId;
  } else {
    const user = await getOrCreateMongoUser();
    if (!user) return DEFAULT_FREE_SUBSCRIPTION;
    targetUserId = user.id;
  }

  const redis = getRedisClient();
  const cacheKey = `gohyred:plan:${targetUserId}`;
  if (redis) {
    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        const rawData = JSON.parse(cached);
        return {
          ...rawData,
          currentPeriodEnd: rawData.currentPeriodEnd ? new Date(rawData.currentPeriodEnd) : null,
        };
      }
    } catch (err) {}
  }

  const fetchPlanData = unstable_cache(
    async (uid: string) => {
      try {
        const sub = await prisma.subscription.findUnique({
          where: { userId: uid },
          include: { plan: true },
        });

        if (!sub) {
          return DEFAULT_FREE_SUBSCRIPTION;
        }

        return {
          planId: sub.plan.planId as PlanId,
          status: sub.status as any,
          interval: sub.interval as any,
          currentPeriodEnd: sub.currentPeriodEnd ? sub.currentPeriodEnd.toISOString() : null,
          cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
          paymentProvider: sub.paymentProvider,
          customerId: sub.customerId,
          providerSubscriptionId: sub.providerSubscriptionId,
        };
      } catch (error) {
        console.error("[getCurrentPlan] Error fetching plan from database:", error);
        return DEFAULT_FREE_SUBSCRIPTION;
      }
    },
    ['user-plan', targetUserId],
    { tags: [`user-plan-${targetUserId}`], revalidate: 3600 }
  );

  const rawData = await fetchPlanData(targetUserId);

  if (redis) {
    try {
      await redis.set(cacheKey, JSON.stringify(rawData), "EX", 300); // 5 mins
    } catch (err) {}
  }

  return {
    ...rawData,
    currentPeriodEnd: rawData.currentPeriodEnd ? new Date(rawData.currentPeriodEnd) : null,
  };
});

/**
 * Get current subscription info
 */
export async function getCurrentSubscription(userId?: string) {
  const planInfo = await getCurrentPlan(userId);
  const isPro = planInfo.planId === 'pro_monthly' || planInfo.planId === 'pro_yearly';
  const isActive = planInfo.status === 'active' || planInfo.status === 'trialing';

  return {
    plan: planInfo.planId,
    status: planInfo.status,
    expiry: planInfo.currentPeriodEnd,
    billingCycle: planInfo.interval,
    isPro: isPro && isActive,
  };
}

/**
 * Check if the user has an active Pro (or higher) subscription.
 */
export async function hasProAccess(userId?: string): Promise<boolean> {
  const sub = await getCurrentSubscription(userId);
  return sub.isPro;
}

/**
 * Check if the user's subscription is currently active (not expired/cancelled).
 */
export async function isSubscriptionActive(userId?: string): Promise<boolean> {
  const planInfo = await getCurrentPlan(userId);
  return planInfo.status === 'active' || planInfo.status === 'trialing';
}

/**
 * Check if user can use the AI Resume Builder feature.
 * Free: 2/day limit. Pro: Unlimited.
 */
export async function canUseResumeAI(userId?: string): Promise<FeatureGateResult> {
  let targetUserId: string;
  if (userId) {
    targetUserId = userId;
  } else {
    const user = await getOrCreateMongoUser();
    if (!user) return { allowed: false, reason: 'Authentication required.', planRequired: 'pro_monthly' };
    targetUserId = user.id;
  }

  const check = await usageService.canUseAI(targetUserId, 'resume-review');
  if (check.allowed) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'Daily AI limit reached for Resume Review. Upgrade to Pro for unlimited access.',
    planRequired: 'pro_monthly',
  };
}

/**
 * Check if user can generate cover letters.
 * Free: 2/day limit. Pro: Unlimited.
 */
export async function canGenerateCoverLetter(userId?: string): Promise<FeatureGateResult> {
  let targetUserId: string;
  if (userId) {
    targetUserId = userId;
  } else {
    const user = await getOrCreateMongoUser();
    if (!user) return { allowed: false, reason: 'Authentication required.', planRequired: 'pro_monthly' };
    targetUserId = user.id;
  }

  const check = await usageService.canUseAI(targetUserId, 'cover-letter');
  if (check.allowed) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'Daily AI limit reached for Cover Letter. Upgrade to Pro for unlimited access.',
    planRequired: 'pro_monthly',
  };
}

/**
 * Check if user can access Interview Preparation.
 * Free: 2/day limit. Pro: Available.
 */
export async function canUseInterviewPrep(userId?: string): Promise<FeatureGateResult> {
  let targetUserId: string;
  if (userId) {
    targetUserId = userId;
  } else {
    const user = await getOrCreateMongoUser();
    if (!user) return { allowed: false, reason: 'Authentication required.', planRequired: 'pro_monthly' };
    targetUserId = user.id;
  }

  const check = await usageService.canUseAI(targetUserId, 'interview-prep');
  if (check.allowed) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'Daily AI limit reached for Interview Prep. Upgrade to Pro for unlimited access.',
    planRequired: 'pro_monthly',
  };
}

/**
 * Check if user can use Smart Job Matching.
 * Free: 2/day limit. Pro: AI-powered smart matching.
 */
export async function canUseSmartMatch(userId?: string): Promise<FeatureGateResult> {
  let targetUserId: string;
  if (userId) {
    targetUserId = userId;
  } else {
    const user = await getOrCreateMongoUser();
    if (!user) return { allowed: false, reason: 'Authentication required.', planRequired: 'pro_monthly' };
    targetUserId = user.id;
  }

  const check = await usageService.canUseAI(targetUserId, 'job-match');
  if (check.allowed) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'Daily AI limit reached for Smart Job Matching. Upgrade to Pro for unlimited access.',
    planRequired: 'pro_monthly',
  };
}

/**
 * Get current AI usage stats for the user.
 */
export async function getAIUsage(userId?: string): Promise<AIUsageInfo> {
  let targetUserId: string;
  if (userId) {
    targetUserId = userId;
  } else {
    const user = await getOrCreateMongoUser();
    if (!user) return { used: 0, limit: 2, resetAt: null };
    targetUserId = user.id;
  }

  const isPro = await hasProAccess(targetUserId);
  if (isPro) {
    return { used: 0, limit: null, resetAt: null };
  }

  try {
    // Get the maximum usage across the main AI features or the primary one (resume-review)
    const used = await usageService.getTodayUsage(targetUserId, 'resume-review');
    
    // Reset date is tomorrow at 00:00:00 local time
    const resetAt = new Date();
    resetAt.setHours(23, 59, 59, 999);

    return {
      used,
      limit: 2,
      resetAt,
    };
  } catch (error) {
    console.error("[getAIUsage] Error calculating usage:", error);
    return { used: 0, limit: 2, resetAt: null };
  }
}

/**
 * Get the plan display name from a planId.
 */
export function getPlanDisplayName(planId: PlanId): string {
  const names: Record<PlanId, string> = {
    free: 'Free',
    pro_monthly: 'Pro (Monthly)',
    pro_yearly: 'Pro (Yearly)',
    recruiter: 'Recruiter',
  };
  return names[planId] ?? 'Free';
}

/**
 * Get a human-readable status string.
 */
export function getStatusLabel(status: SubscriptionInfo['status']): string {
  const labels: Record<SubscriptionInfo['status'], string> = {
    active: 'Active',
    cancelled: 'Cancelled',
    expired: 'Expired',
    trialing: 'Trial',
  };
  return labels[status] ?? 'Unknown';
}

/**
 * Upgrade handler.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function handleUpgrade(_planId?: PlanId, _interval?: 'monthly' | 'yearly'): void {
  // handoff is managed by routing directly to create-checkout endpoint on client side
}

/**
 * Check if a user can run an AI Resume Analysis.
 * Free: not available. Pro Monthly: 3/week. Pro Yearly: 5/week.
 */
export async function canRunResumeAnalysis(userId?: string): Promise<{
  allowed: boolean;
  isPro: boolean;
  used: number;
  limit: number | null;
  reason?: string;
}> {
  let targetUserId: string;
  if (userId) {
    targetUserId = userId;
  } else {
    const user = await getOrCreateMongoUser();
    if (!user) return { allowed: false, isPro: false, used: 0, limit: 0, reason: 'Authentication required.' };
    targetUserId = user.id;
  }

  const isPro = await hasProAccess(targetUserId);

  // Pure peek — never consumes quota.
  if (!isPro) {
    return {
      allowed: false,
      isPro: false,
      used: 0,
      limit: 0,
      reason: 'Resume Analysis is a Pro feature. Upgrade to Pro to unlock detailed resume insights and ATS scoring.',
    };
  }

  const { usageService } = await import("./usageService");
  const { RESUME_ANALYSIS_FEATURE } = await import("./entitlements");
  const { getPlanLimits } = await import("./plan-limits");
  const plan = await getCurrentPlan(targetUserId);
  const limits = getPlanLimits(plan.planId);
  const used = await usageService.getWeekUsage(targetUserId, RESUME_ANALYSIS_FEATURE);
  const limit = limits.resumeAnalysisPerWeek;

  if (limit == null) {
    return { allowed: true, isPro: true, used, limit: null };
  }
  if (used < limit) {
    return { allowed: true, isPro: true, used, limit };
  }

  return {
    allowed: false,
    isPro: true,
    used,
    limit,
    reason: "You've used your weekly Resume Analysis allowance. Your allowance resets Monday.",
  };
}

/**
 * Get permitted job portal sources for a user based on subscription.
 * Free: ['linkedin', 'wellfound']
 * Premium: null (all portals allowed)
 */
export async function getPermittedJobSources(userId?: string): Promise<{
  isPro: boolean;
  allowedSources: string[] | null;
}> {
  const freeSources = ['linkedin', 'wellfound', 'indeed', 'internshala', 'foundit', 'naukri', 'careers', 'company_career', 'company_website'];

  if (!userId) {
    return { isPro: false, allowedSources: freeSources };
  }

  const isPro = await hasProAccess(userId);
  if (isPro) {
    return { isPro: true, allowedSources: null };
  }

  return { isPro: false, allowedSources: freeSources };
}

import { isPremiumPortal } from './portal-gating';
export { isPremiumPortal };

/**
 * Check if a user can apply to a job on a specific portal.
 * STRICTLY subscription-based. BYOK has NO role in unlocking Premium portals.
 */
export async function canApplyToJobPortal(
  userId?: string,
  source?: string | null,
  sourceCategory?: string | null
): Promise<{
  allowed: boolean;
  isPro: boolean;
  isPremiumPortal: boolean;
  code?: string;
  message?: string;
}> {
  const isPremium = isPremiumPortal(source, sourceCategory);

  // If it's a Free portal (LinkedIn / Wellfound) -> Everyone can apply
  if (!isPremium) {
    return { allowed: true, isPro: false, isPremiumPortal: false };
  }

  // If it's a Premium portal -> Check Pro subscription strictly. BYOK has NO role.
  if (!userId) {
    return {
      allowed: false,
      isPro: false,
      isPremiumPortal: true,
      code: 'PREMIUM_SUBSCRIPTION_REQUIRED',
      message: 'Upgrade to Premium to access this job portal.',
    };
  }

  const isPro = await hasProAccess(userId);
  if (isPro) {
    return { allowed: true, isPro: true, isPremiumPortal: true };
  }

  return {
    allowed: false,
    isPro: false,
    isPremiumPortal: true,
    code: 'PREMIUM_SUBSCRIPTION_REQUIRED',
    message: 'Upgrade to Premium to access this job portal.',
  };
}
