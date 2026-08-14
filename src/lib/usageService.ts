import { prisma } from './prisma';
import { getCurrentSubscription } from './subscription';

/**
 * Service to manage and enforce AI usage limits.
 *
 * All date keys are computed in the Asia/Kolkata timezone so a "day" /
 * "week" boundary is the same for every user regardless of server TZ.
 * Daily rows are keyed by YYYY-MM-DD; weekly rows are keyed by the
 * Monday of the ISO week (YYYY-MM-DD), so one row per user/feature/week.
 */
export const usageService = {
  /**
   * Get the current date formatted as YYYY-MM-DD in Asia/Kolkata.
   */
  getTodayDateString(): string {
    const today = new Date(
      new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })
    );
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  },

  /**
   * Get the Monday of the current week as YYYY-MM-DD (Asia/Kolkata).
   * Used as the period key for weekly quotas (resume analysis / ATS).
   */
  getWeekDateString(): string {
    const now = new Date(
      new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })
    );
    const day = now.getDay(); // 0 = Sunday
    const diffToMonday = (day + 6) % 7; // days since Monday
    const monday = new Date(now);
    monday.setDate(now.getDate() - diffToMonday);
    const yyyy = monday.getFullYear();
    const mm = String(monday.getMonth() + 1).padStart(2, '0');
    const dd = String(monday.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  },

  /**
   * Next daily reset timestamp (midnight Asia/Kolkata) as an ISO string.
   */
  getDailyResetAt(): string {
    const now = new Date(
      new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })
    );
    const next = new Date(now);
    next.setDate(now.getDate() + 1);
    next.setHours(0, 0, 0, 0);
    // Convert back to a real UTC Date for serialization.
    return new Date(
      next.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })
    ).toISOString();
  },

  /**
   * Next weekly reset timestamp (Monday midnight Asia/Kolkata) as ISO string.
   */
  getWeekResetAt(): string {
    const now = new Date(
      new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })
    );
    const day = now.getDay();
    const diffToMonday = (day + 6) % 7;
    const daysUntilNextMonday = diffToMonday === 0 ? 7 : diffToMonday;
    const next = new Date(now);
    next.setDate(now.getDate() + daysUntilNextMonday);
    next.setHours(0, 0, 0, 0);
    return new Date(
      next.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })
    ).toISOString();
  },

  /**
   * Get the usage count for a user/feature for a specific period key.
   */
  async getUsageForPeriod(userId: string, featureName: string, periodKey: string): Promise<number> {
    const record = await prisma.userUsage.findUnique({
      where: {
        userId_featureName_usageDate: {
          userId,
          featureName,
          usageDate: periodKey,
        },
      },
    });
    return record?.usageCount ?? 0;
  },

  /**
   * Get the usage count for a user/feature on the current calendar day.
   */
  async getTodayUsage(userId: string, featureName: string): Promise<number> {
    return this.getUsageForPeriod(userId, featureName, this.getTodayDateString());
  },

  /**
   * Get the usage count for a user/feature for the current week.
   */
  async getWeekUsage(userId: string, featureName: string): Promise<number> {
    return this.getUsageForPeriod(userId, featureName, this.getWeekDateString());
  },

  /**
   * Peek at current usage WITHOUT incrementing. Used to fail fast with a
   * friendly message before expensive work, while the actual quota is
   * consumed only after a successful operation (atomicIncrement).
   */
  async peekUsage(userId: string, featureName: string, periodKey?: string): Promise<number> {
    return this.getUsageForPeriod(userId, featureName, periodKey ?? this.getTodayDateString());
  },

  /**
   * Increment the usage count for a user/feature on the current period.
   * Only for internal/uncounted bookkeeping; enforcement paths should use
   * checkAndIncrement / atomicIncrement instead.
   */
  async incrementUsage(
    userId: string,
    featureName: string,
    clerkUserId?: string,
    periodKey?: string
  ): Promise<void> {
    const key = periodKey ?? this.getTodayDateString();
    await prisma.userUsage.upsert({
      where: {
        userId_featureName_usageDate: { userId, featureName, usageDate: key },
      },
      update: { usageCount: { increment: 1 } },
      create: {
        userId,
        clerkUserId: clerkUserId || null,
        featureName,
        usageDate: key,
        usageCount: 1,
      },
    });
  },

  /**
   * Decrement usage (used to refund a quota when an operation fails AFTER
   * the check-and-increment succeeded). Never drops below 0.
   */
  async decrementUsage(
    userId: string,
    featureName: string,
    periodKey?: string
  ): Promise<void> {
    const key = periodKey ?? this.getTodayDateString();
    await prisma.userUsage.updateMany({
      where: {
        userId,
        featureName,
        usageDate: key,
        usageCount: { gt: 0 },
      },
      data: { usageCount: { decrement: 1 } },
    });
  },

  /**
   * Check if a user can use a specific AI feature (legacy default behavior:
   * Free 2/day, Pro unlimited). Prefer checkAndIncrement with explicit
   * limits for new features.
   */
  async canUseAI(userId: string, featureName: string): Promise<{ allowed: boolean; used: number; limit: number | null }> {
    const sub = await getCurrentSubscription(userId);
    if (sub.isPro) {
      return { allowed: true, used: 0, limit: null };
    }

    const todayUsage = await this.getTodayUsage(userId, featureName);
    const limit = 2;

    if (todayUsage < limit) {
      return { allowed: true, used: todayUsage, limit };
    }

    return { allowed: false, used: todayUsage, limit };
  },

  /**
   * Check and increment the usage of a feature in a single concurrency-safe
   * workflow.
   *
   * Defaults preserve the legacy behavior: Free users get `freeLimit` (2) uses
   * per calendar day, Pro users are unlimited. Pass options to override the
   * limits per feature (e.g. Match My Skills: 2 free / unlimited pro) and to
   * customize the denial code/message per tier.
   *
   * The counter is race-safe: the increment is a conditional UPDATE that only
   * succeeds while the count is below the limit, so rapid duplicate clicks
   * cannot overshoot the limit.
   */
  async checkAndIncrement(
    userId: string,
    featureName: string,
    clerkUserId?: string,
    options?: {
      freeLimit?: number;
      proLimit?: number | null; // null/undefined = unlimited for Pro
      deniedCode?: string;
      deniedMessage?: string;
      proDeniedCode?: string;
      proDeniedMessage?: string;
      periodKey?: string; // default: today's YYYY-MM-DD; pass week key for weekly quotas
    }
  ): Promise<{
    allowed: boolean;
    code?: string;
    message?: string;
    limit?: number | null;
    used?: number;
    remaining?: number | string;
    periodKey?: string;
  }> {
    const sub = await getCurrentSubscription(userId);

    const freeLimit = options?.freeLimit ?? 2;
    const proLimit = options?.proLimit ?? null;
    const deniedCode = options?.deniedCode ?? 'RESUME_DAILY_LIMIT_REACHED';
    const deniedMessage =
      options?.deniedMessage ??
      "You have reached today's free resume analysis limit. Upgrade to Pro for unlimited uploads and analysis.";
    const proDeniedCode = options?.proDeniedCode ?? deniedCode;
    const proDeniedMessage = options?.proDeniedMessage ?? deniedMessage;
    const periodKey = options?.periodKey ?? this.getTodayDateString();

    if (sub.isPro) {
      // Pro with no limit → always allowed, nothing tracked.
      if (proLimit == null) {
        return { allowed: true, used: 0, limit: null, remaining: 'Unlimited', periodKey };
      }

      // Pro with a per-period limit → check-and-increment against it.
      const result = await this.atomicIncrement(userId, featureName, clerkUserId, proLimit, periodKey);
      if (!result.allowed) {
        return {
          allowed: false,
          code: proDeniedCode,
          message: proDeniedMessage,
          limit: proLimit,
          used: result.used,
          remaining: 0,
          periodKey,
        };
      }
      return {
        allowed: true,
        limit: proLimit,
        used: result.used,
        remaining: Math.max(0, proLimit - result.used),
        periodKey,
      };
    }

    // Free users → check-and-increment against the free limit.
    const result = await this.atomicIncrement(userId, featureName, clerkUserId, freeLimit, periodKey);
    if (!result.allowed) {
      return {
        allowed: false,
        code: deniedCode,
        message: deniedMessage,
        limit: freeLimit,
        used: result.used,
        remaining: 0,
        periodKey,
      };
    }
    return {
      allowed: true,
      limit: freeLimit,
      used: result.used,
      remaining: Math.max(0, freeLimit - result.used),
      periodKey,
    };
  },

  /**
  /**
   * Race-safe period counter. The increment is a conditional UPDATE restricted
   * to `usageCount < limit`, so two concurrent requests cannot both pass the
   * limit check — at most `limit` increments succeed per period.
   */
  async atomicIncrement(
    userId: string,
    featureName: string,
    clerkUserId: string | undefined,
    limit: number,
    periodKey?: string
  ): Promise<{ allowed: boolean; used: number }> {
    const key = periodKey ?? this.getTodayDateString();

    return prisma.$transaction(async (tx) => {
      // 1) Conditional atomic increment — only succeeds while count < limit.
      const updated = await tx.userUsage.updateMany({
        where: {
          userId,
          featureName,
          usageDate: key,
          usageCount: { lt: limit },
        },
        data: { usageCount: { increment: 1 } },
      });

      if (updated.count === 1) {
        const record = await tx.userUsage.findUnique({
          where: {
            userId_featureName_usageDate: { userId, featureName, usageDate: key },
          },
        });
        return { allowed: true, used: record?.usageCount ?? 1 };
      }

      // 2) Row already exists and is at the limit → deny.
      const existing = await tx.userUsage.findUnique({
        where: {
          userId_featureName_usageDate: { userId, featureName, usageDate: key },
        },
      });
      if (existing) {
        return { allowed: false, used: existing.usageCount };
      }

      // 3) No row yet → create it with count 1. If a concurrent request creates
      //    it first (unique constraint), fall back to the conditional increment.
      try {
        await tx.userUsage.create({
          data: {
            userId,
            clerkUserId: clerkUserId || null,
            featureName,
            usageDate: key,
            usageCount: 1,
          },
        });
        return { allowed: true, used: 1 };
      } catch {
        const retry = await tx.userUsage.updateMany({
          where: {
            userId,
            featureName,
            usageDate: key,
            usageCount: { lt: limit },
          },
          data: { usageCount: { increment: 1 } },
        });
        if (retry.count === 1) {
          const record = await tx.userUsage.findUnique({
            where: {
              userId_featureName_usageDate: { userId, featureName, usageDate: key },
            },
          });
          return { allowed: true, used: record?.usageCount ?? 1 };
        }
        const finalRecord = await tx.userUsage.findUnique({
          where: {
            userId_featureName_usageDate: { userId, featureName, usageDate: key },
          },
        });
        return { allowed: false, used: finalRecord?.usageCount ?? limit };
      }
    });
  },
};
