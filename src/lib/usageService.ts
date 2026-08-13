import { prisma } from './prisma';
import { getCurrentSubscription } from './subscription';

/**
 * Service to manage and enforce AI usage limits.
 */
export const usageService = {
  /**
   * Get the current date formatted as YYYY-MM-DD in local time
   */
  getTodayDateString(): string {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  },

  /**
   * Get the usage count for a user for a specific feature on the current calendar day
   */
  async getTodayUsage(userId: string, featureName: string): Promise<number> {
    const todayStr = this.getTodayDateString();
    const record = await prisma.userUsage.findUnique({
      where: {
        userId_featureName_usageDate: {
          userId,
          featureName,
          usageDate: todayStr,
        },
      },
    });
    return record?.usageCount ?? 0;
  },

  /**
   * Increment the usage count for a user for a specific feature on the current calendar day
   */
  async incrementUsage(userId: string, featureName: string, clerkUserId?: string): Promise<void> {
    const todayStr = this.getTodayDateString();
    await prisma.userUsage.upsert({
      where: {
        userId_featureName_usageDate: {
          userId,
          featureName,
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
        featureName,
        usageDate: todayStr,
        usageCount: 1,
      },
    });
  },

  /**
   * Check if a user can use a specific AI feature.
   * If they are Pro, always allowed.
   * If Free, allowed if today's usage < 2.
   */
  async canUseAI(userId: string, featureName: string): Promise<{ allowed: boolean; used: number; limit: number | null }> {
    const sub = await getCurrentSubscription(userId);
    if (sub.isPro) {
      return { allowed: true, used: 0, limit: null };
    }

    const todayUsage = await this.getTodayUsage(userId, featureName);
    const limit = 2; // 2 requests per calendar day for Free users

    if (todayUsage < limit) {
      return { allowed: true, used: todayUsage, limit };
    }

    return { allowed: false, used: todayUsage, limit };
  },

  /**
   * Check and increment the usage of an AI feature in a single concurrency-safe workflow.
   * If user is Pro, continues without incrementing.
   * If Free and today's usage < 2, increments and continues.
   * Otherwise returns allowed: false with RESUME_DAILY_LIMIT_REACHED code.
   */
  async checkAndIncrement(userId: string, featureName: string, clerkUserId?: string): Promise<{
    allowed: boolean;
    code?: string;
    message?: string;
    limit?: number | null;
    used?: number;
    remaining?: number | string;
  }> {
    const sub = await getCurrentSubscription(userId);
    if (sub.isPro) {
      return { allowed: true, used: 0, limit: null, remaining: "Unlimited" };
    }

    const limit = 2; // 2 requests per calendar day for Free users
    const todayStr = this.getTodayDateString();

    const result = await prisma.$transaction(async (tx) => {
      const record = await tx.userUsage.findUnique({
        where: {
          userId_featureName_usageDate: {
            userId,
            featureName,
            usageDate: todayStr,
          },
        },
      });

      const currentUsage = record?.usageCount ?? 0;
      if (currentUsage >= limit) {
        return { allowed: false, used: currentUsage, limit };
      }

      await tx.userUsage.upsert({
        where: {
          userId_featureName_usageDate: {
            userId,
            featureName,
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
          featureName,
          usageDate: todayStr,
          usageCount: 1,
        },
      });

      return { allowed: true, used: currentUsage + 1, limit };
    });

    if (!result.allowed) {
      return {
        allowed: false,
        code: 'RESUME_DAILY_LIMIT_REACHED',
        message: "You have reached today's free resume analysis limit. Upgrade to Pro for unlimited uploads and analysis.",
        limit: result.limit,
        used: result.used,
        remaining: 0
      };
    }

    return {
      allowed: true,
      limit: result.limit,
      used: result.used,
      remaining: Math.max(0, limit - result.used)
    };
  },

  /**
   * Get total usage for a user for a specific feature in the rolling past 7 days
   */
  async getWeeklyUsage(userId: string, featureName: string): Promise<number> {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
    const yyyy = sevenDaysAgo.getFullYear();
    const mm = String(sevenDaysAgo.getMonth() + 1).padStart(2, '0');
    const dd = String(sevenDaysAgo.getDate()).padStart(2, '0');
    const sevenDaysAgoStr = `${yyyy}-${mm}-${dd}`;

    const result = await prisma.userUsage.aggregate({
      _sum: { usageCount: true },
      where: {
        userId,
        featureName,
        usageDate: { gte: sevenDaysAgoStr },
      },
    });
    return result._sum?.usageCount ?? 0;
  },

  /**
   * Check weekly limit for Resume Analysis:
   * Free: 0 (PRO_REQUIRED)
   * Pro Monthly: 5/week
   * Pro Yearly: 7/week
   * NO usage slot is consumed by checking.
   */
  async checkWeeklyResumeAnalysisLimit(userId: string, planId: string): Promise<{
    allowed: boolean;
    used: number;
    limit: number;
    code?: string;
    message?: string;
  }> {
    if (planId !== 'pro_monthly' && planId !== 'pro_yearly') {
      return {
        allowed: false,
        used: 0,
        limit: 0,
        code: 'PRO_REQUIRED',
        message: 'Resume Analyzer is available with Pro.',
      };
    }

    const limit = planId === 'pro_yearly' ? 7 : 5;
    const used = await this.getWeeklyUsage(userId, 'resume-analyzer');

    if (used >= limit) {
      return {
        allowed: false,
        used,
        limit,
        code: 'WEEKLY_ANALYSIS_LIMIT_REACHED',
        message: `You've reached your ${limit} resume analyses for this week.`,
      };
    }

    return { allowed: true, used, limit };
  },

  /**
   * Check weekly limit for Resume Uploads:
   * Free: 2/week
   * Pro Monthly: 5/week
   * Pro Yearly: 7/week
   * NO usage slot is consumed by checking.
   */
  async checkWeeklyResumeUploadLimit(userId: string, planId: string): Promise<{
    allowed: boolean;
    used: number;
    limit: number;
    code?: string;
    message?: string;
  }> {
    let limit = 2;
    let message = "You've reached your 2 resume uploads for this week.";

    if (planId === 'pro_yearly') {
      limit = 7;
      message = "You've reached your 7 resume uploads for this week.";
    } else if (planId === 'pro_monthly') {
      limit = 5;
      message = "You've reached your 5 resume uploads for this week.";
    }

    const used = await this.getWeeklyUsage(userId, 'resume-upload');

    if (used >= limit) {
      return {
        allowed: false,
        used,
        limit,
        code: 'RESUME_UPLOAD_LIMIT_REACHED',
        message,
      };
    }

    return { allowed: true, used, limit };
  }
};
