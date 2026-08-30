import { prisma } from './prisma';
import { getCurrentSubscription } from './subscription';
import { getPlanLimits, getPlanLabel } from './plan-limits';
import { usageService } from './usageService';

// ── Feature keys stored in userUsage ────────────────────────────────────────
export const MATCH_SKILLS_FEATURE = 'match-my-skills';
export const RESUME_UPLOAD_FEATURE = 'resume-upload';
export const RESUME_ANALYSIS_FEATURE = 'resume-analysis';
export const ATS_SCORE_FEATURE = 'ats-score';

// Legacy exported constants (kept for compatibility).
export const FREE_JOB_VISIT_LIMIT = 50;
export const FREE_DAILY_SEARCH_LIMIT = 2;
export const FREE_MATCH_SKILLS_LIMIT = 2;
export const PRO_MATCH_SKILLS_LIMIT = null; // Pro Match My Skills is unlimited

/**
 * Helper: compute today's YYYY-MM-DD in Asia/Kolkata (same convention the
 * job-visit and search logs already use).
 */
function kolkataDateString(d = new Date()): string {
  const k = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  return `${k.getFullYear()}-${String(k.getMonth() + 1).padStart(2, '0')}-${String(k.getDate()).padStart(2, '0')}`;
}

// ============================================================
// JOB OPENINGS ACCESSED (daily)
// Free 50/day · Pro Monthly 200/day · Pro Yearly 250/day
// ============================================================
export async function checkJobVisitEntitlement(userId: string, jobId: string): Promise<{
  allowed: boolean;
  code?: string;
  message?: string;
  currentCount: number;
  limit: number | null;
  isPro: boolean;
}> {
  if (!userId || !jobId) {
    return {
      allowed: false,
      code: 'INVALID_PARAMETERS',
      message: 'User ID and Job ID are required',
      currentCount: 0,
      limit: FREE_JOB_VISIT_LIMIT,
      isPro: false,
    };
  }

  try {
    const sub = await getCurrentSubscription(userId);
    const limits = getPlanLimits(sub.plan);
    const isPro = sub.isPro;

    // Pro with unlimited access → allow without tracking.
    if (limits.jobsPerDay == null) {
      return { allowed: true, currentCount: 0, limit: null, isPro };
    }

    const usageDate = kolkataDateString();
    const currentCount = await prisma.userJobVisitLog.count({
      where: { userId, usageDate },
    });

    if (currentCount >= limits.jobsPerDay) {
      return {
        allowed: false,
        code: isPro ? 'PRO_JOB_LIMIT_REACHED' : 'FREE_JOB_LIMIT_REACHED',
        message: isPro
          ? "You've reached today's job access limit. Your allowance resets automatically — try again later."
          : "You've explored all the jobs available today. Upgrade to Pro to unlock a higher daily job limit and more powerful job-search features.",
        currentCount,
        limit: limits.jobsPerDay,
        isPro,
      };
    }

    // Log the visit. Duplicate visits to the same job on the same day are
    // tolerated (unique constraint) without consuming an extra slot.
    try {
      await prisma.userJobVisitLog.create({
        data: { userId, jobId, usageDate },
      });
    } catch {
      // P2002 duplicate → already logged today, still allowed.
    }

    return {
      allowed: true,
      currentCount: currentCount + 1,
      limit: limits.jobsPerDay,
      isPro,
    };
  } catch (error) {
    console.error('[checkJobVisitEntitlement] Error:', error);
    // On error, allow access but don't track (fail open for better UX).
    return { allowed: true, currentCount: 0, limit: FREE_JOB_VISIT_LIMIT, isPro: false };
  }
}

// ============================================================
// JOB SEARCHES (daily, distinct query intents)
// Free 2/day · Pro Unlimited
// ============================================================
export async function checkSearchEntitlement(
  userId: string,
  searchHash: string,
  isDefaultSearch: boolean = false
): Promise<{
  allowed: boolean;
  code?: string;
  message?: string;
  used?: number;
  limit?: number | null;
}> {
  if (isDefaultSearch) return { allowed: true };

  const sub = await getCurrentSubscription(userId);
  const limits = getPlanLimits(sub.plan);
  if (sub.isPro || limits.searchesPerDay == null) return { allowed: true };

  const usageDate = kolkataDateString();

  // Same exact query already searched today (pagination/refresh) → allowed.
  const existing = await prisma.userSearchLog.findFirst({
    where: { userId, usageDate, searchHash },
  });
  if (existing) return { allowed: true };

  const count = await prisma.userSearchLog.count({
    where: { userId, usageDate },
  });

  if (count >= limits.searchesPerDay) {
    return {
      allowed: false,
      code: 'FREE_SEARCH_LIMIT_REACHED',
      message: "You've used today's free searches. Your free searches reset tomorrow — upgrade to Pro for unlimited job searches.",
      used: count,
      limit: limits.searchesPerDay,
    };
  }

  try {
    await prisma.userSearchLog.create({
      data: { userId, searchHash, usageDate },
    });
  } catch {
    // Duplicate (unique constraint) → already counted, still allowed.
  }

  return { allowed: true, used: count + 1, limit: limits.searchesPerDay };
}

// ============================================================
// MATCH MY SKILLS (daily)
// Free 2/day · Pro Unlimited
// ============================================================
export async function checkMatchSkillsEntitlement(
  userId: string,
  clerkUserId?: string
): Promise<{
  allowed: boolean;
  code?: string;
  message?: string;
  limit?: number | null;
  used?: number;
  remaining?: number | string;
}> {
  return usageService.checkAndIncrement(userId, MATCH_SKILLS_FEATURE, clerkUserId, {
    freeLimit: FREE_MATCH_SKILLS_LIMIT,
    proLimit: PRO_MATCH_SKILLS_LIMIT,
    // Free user over the limit → Upgrade to Pro experience.
    deniedCode: 'UPGRADE_TO_PRO',
    deniedMessage:
      "You've used today's free Match My Skills searches. Upgrade to Pro for unlimited skill-based job matching.",
  });
}

// ============================================================
// RESUME UPLOADS (daily)
// Free 2/day · Pro Monthly 5/day · Pro Yearly 7/day
// ============================================================
export async function checkResumeUploadEntitlement(
  userId: string,
  clerkUserId?: string
): Promise<{
  allowed: boolean;
  code?: string;
  message?: string;
  limit?: number | null;
  used?: number;
  remaining?: number | string;
}> {
  const sub = await getCurrentSubscription(userId);
  const limits = getPlanLimits(sub.plan);

  if (sub.isPro && limits.resumeUploadsPerDay == null) {
    return { allowed: true, used: 0, limit: null, remaining: 'Unlimited' };
  }

  return usageService.checkAndIncrement(userId, RESUME_UPLOAD_FEATURE, clerkUserId, {
    freeLimit: limits.resumeUploadsPerDay ?? 2,
    proLimit: limits.resumeUploadsPerDay ?? 2,
    deniedCode: 'UPGRADE_TO_PRO',
    deniedMessage:
      "You've reached today's free resume upload limit. Upgrade to Pro for more resume uploads every day.",
    proDeniedCode: 'PRO_UPLOAD_LIMIT_REACHED',
    proDeniedMessage:
      "You've reached today's resume upload limit. Your allowance resets automatically — try again later.",
  });
}

// ============================================================
// RESUME ANALYSIS (weekly · Pro-only)
// Free: not available · Pro Monthly 3/week · Pro Yearly 5/week
// ============================================================
export async function checkResumeAnalysisEntitlement(
  userId: string,
  clerkUserId?: string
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
  const limits = getPlanLimits(sub.plan);

  if (!sub.isPro) {
    return {
      allowed: false,
      code: 'PRO_REQUIRED',
      message: 'Resume Analysis is a Pro feature. Upgrade to Pro to unlock detailed resume insights.',
      limit: 0,
      used: 0,
      remaining: 0,
    };
  }
  if (limits.resumeAnalysisPerWeek == null) {
    return { allowed: true, used: 0, limit: null, remaining: 'Unlimited' };
  }

  return usageService.checkAndIncrement(userId, RESUME_ANALYSIS_FEATURE, clerkUserId, {
    freeLimit: limits.resumeAnalysisPerWeek,
    proLimit: limits.resumeAnalysisPerWeek,
    proDeniedCode: 'PRO_ANALYSIS_LIMIT_REACHED',
    proDeniedMessage:
      "You've used your weekly Resume Analysis allowance. Your allowance resets Monday — try again later.",
    periodKey: usageService.getWeekDateString(),
  });
}

// ============================================================
// ATS SCORE (weekly · Pro-only)
// Free: not available · Pro Monthly 3/week · Pro Yearly 5/week
// ============================================================
export async function checkAtsScoreEntitlement(
  userId: string,
  clerkUserId?: string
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
  const limits = getPlanLimits(sub.plan);

  if (!sub.isPro) {
    return {
      allowed: false,
      code: 'PRO_REQUIRED',
      message: 'ATS Score Analysis is a Pro feature. Upgrade to Pro to analyze your resume against ATS requirements.',
      limit: 0,
      used: 0,
      remaining: 0,
    };
  }
  if (limits.atsPerWeek == null) {
    return { allowed: true, used: 0, limit: null, remaining: 'Unlimited' };
  }

  return usageService.checkAndIncrement(userId, ATS_SCORE_FEATURE, clerkUserId, {
    freeLimit: limits.atsPerWeek,
    proLimit: limits.atsPerWeek,
    proDeniedCode: 'PRO_ATS_LIMIT_REACHED',
    proDeniedMessage:
      "You've used your weekly ATS Score allowance. Your allowance resets Monday — try again later.",
    periodKey: usageService.getWeekDateString(),
  });
}

// ============================================================
// SAVED JOBS (cumulative count, not a daily quota)
// Free: 20 saved jobs · Pro: no restrictive limit
// ============================================================
export async function checkSavedJobEntitlement(userId: string): Promise<{
  allowed: boolean;
  code?: string;
  message?: string;
  used: number;
  limit: number | null;
}> {
  const [sub, used] = await Promise.all([
    getCurrentSubscription(userId),
    prisma.savedJob.count({ where: { userId } }),
  ]);
  const limits = getPlanLimits(sub.plan);

  if (limits.savedJobs == null) {
    return { allowed: true, used, limit: null };
  }

  if (used >= limits.savedJobs) {
    return {
      allowed: false,
      code: 'FREE_SAVED_JOBS_LIMIT_REACHED',
      message: `You've reached your free limit of ${limits.savedJobs} saved jobs. Unsaved jobs to save more, or upgrade to Pro for unlimited saved jobs.`,
      used,
      limit: limits.savedJobs,
    };
  }

  return { allowed: true, used, limit: limits.savedJobs };
}

// ============================================================
// Aggregate usage snapshot for dashboards & the /api/user/usage API
// ============================================================
export async function getPlanUsageSnapshot(userId: string) {
  const sub = await getCurrentSubscription(userId);
  const limits = getPlanLimits(sub.plan);
  const isPro = sub.isPro;
  const todayStr = kolkataDateString();
  const weekKey = usageService.getWeekDateString();

  const [jobVisits, searches, matchSkills, uploads, analysisWeek, atsWeek, savedCount] =
    await Promise.all([
      prisma.userJobVisitLog.count({ where: { userId, usageDate: todayStr } }),
      prisma.userSearchLog.count({ where: { userId, usageDate: todayStr } }),
      usageService.getTodayUsage(userId, MATCH_SKILLS_FEATURE),
      usageService.getTodayUsage(userId, RESUME_UPLOAD_FEATURE),
      usageService.getUsageForPeriod(userId, RESUME_ANALYSIS_FEATURE, weekKey),
      usageService.getUsageForPeriod(userId, ATS_SCORE_FEATURE, weekKey),
      prisma.savedJob.count({ where: { userId } }),
    ]);

  const dailyResetAt = usageService.getDailyResetAt();
  const weekResetAt = usageService.getWeekResetAt();

  const daily = {
    jobs: {
      used: jobVisits,
      limit: limits.jobsPerDay,
      unlimited: limits.jobsPerDay == null,
      remaining: limits.jobsPerDay == null ? null : Math.max(0, limits.jobsPerDay - jobVisits),
      resetAt: dailyResetAt,
    },
    searches: {
      used: searches,
      limit: limits.searchesPerDay,
      unlimited: limits.searchesPerDay == null,
      remaining: limits.searchesPerDay == null ? null : Math.max(0, limits.searchesPerDay - searches),
      resetAt: dailyResetAt,
    },
    matchMySkills: {
      used: matchSkills,
      limit: limits.matchMySkillsPerDay,
      unlimited: limits.matchMySkillsPerDay == null,
      remaining: limits.matchMySkillsPerDay == null ? null : Math.max(0, limits.matchMySkillsPerDay - matchSkills),
      resetAt: dailyResetAt,
    },
    resumeUploads: {
      used: uploads,
      limit: limits.resumeUploadsPerDay,
      unlimited: limits.resumeUploadsPerDay == null,
      remaining: limits.resumeUploadsPerDay == null ? null : Math.max(0, limits.resumeUploadsPerDay - uploads),
      resetAt: dailyResetAt,
    },
  };

  const weekly = {
    resumeAnalysis: {
      used: analysisWeek,
      limit: limits.resumeAnalysisPerWeek,
      unlimited: limits.resumeAnalysisPerWeek == null,
      remaining: limits.resumeAnalysisPerWeek == null ? null : Math.max(0, limits.resumeAnalysisPerWeek - analysisWeek),
      resetAt: weekResetAt,
      resetsOn: 'Monday',
    },
    atsScore: {
      used: atsWeek,
      limit: limits.atsPerWeek,
      unlimited: limits.atsPerWeek == null,
      remaining: limits.atsPerWeek == null ? null : Math.max(0, limits.atsPerWeek - atsWeek),
      resetAt: weekResetAt,
      resetsOn: 'Monday',
    },
  };

  const savedJobs = {
    used: savedCount,
    limit: limits.savedJobs,
    unlimited: limits.savedJobs == null,
    remaining: limits.savedJobs == null ? null : Math.max(0, limits.savedJobs - savedCount),
  };

  return {
    planId: sub.plan,
    planName: getPlanLabel(sub.plan),
    isPro,
    billingInterval: sub.billingCycle,
    currentPeriodEnd: sub.expiry,
    daily,
    weekly,
    savedJobs,
    featureUsage: {
      [MATCH_SKILLS_FEATURE]: matchSkills,
      [RESUME_UPLOAD_FEATURE]: uploads,
      [RESUME_ANALYSIS_FEATURE]: analysisWeek,
      [ATS_SCORE_FEATURE]: atsWeek,
    },
    usageDate: todayStr,
  };
}
