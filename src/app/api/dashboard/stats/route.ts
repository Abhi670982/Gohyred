import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRedisClient } from "@/lib/queue";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";
import { getGlobalJobCounts } from "@/lib/global-job-counts";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const userIdStr = user.id;

    // --- REDIS CACHE CHECK ---
    const redis = getRedisClient();
    const cacheKey = `dashboard:stats:user:${userIdStr}`;
    if (redis) {
      try {
        const cached = await redis.get(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          const response = NextResponse.json(parsed);
          response.headers.set('Cache-Control', 'private, max-age=300, stale-while-revalidate=600');
          return response;
        }
      } catch (err) {
        console.warn("[Dashboard Stats API] Redis cache read error:", err);
      }
    }
    // -------------------------

    const now = new Date();
    const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const oneMonthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    // Shared global job counts (30-min cached, single-flight) replace the
    // three per-request global COUNTs this route used to run (audit item 15).
    const globalCountsPromise = getGlobalJobCounts();

    const [
      appliedCount,
      appliedThisWeek,
      appliedThisMonth,
      interviewCount,
      offerCount,
      savedCount,
      globalCounts,
    ] = await Promise.all([
      prisma.application.count({ where: { userId: userIdStr } }),
      prisma.application.count({ where: { userId: userIdStr, appliedAt: { gte: oneWeekAgo } } }),
      prisma.application.count({ where: { userId: userIdStr, appliedAt: { gte: oneMonthAgo } } }),
      prisma.application.count({ where: { userId: userIdStr, status: "Interview" } }),
      prisma.application.count({ where: { userId: userIdStr, status: "Offer" } }),
      prisma.savedJob.count({ where: { userId: userIdStr } }),
      globalCountsPromise,
    ]);

    const totalJobsCount = globalCounts.careersCount + globalCounts.portalCount;
    const portalJobsCount = globalCounts.portalCount;
    const companyCareersCount = globalCounts.careersCount;

    const { hasProAccess } = await import("@/lib/subscription");
    const { getPlanLimits } = await import("@/lib/plan-limits");
    const { getCurrentPlan } = await import("@/lib/subscription");
    const { usageService } = await import("@/lib/usageService");
    const { RESUME_ANALYSIS_FEATURE } = await import("@/lib/entitlements");

    const isPro = await hasProAccess(userIdStr);
    const planInfo = await getCurrentPlan(userIdStr);
    const planLimits = getPlanLimits(planInfo.planId);
    const analysisUsed = await usageService.getWeekUsage(userIdStr, RESUME_ANALYSIS_FEATURE);
    const analysisLimit = planLimits.resumeAnalysisPerWeek;

    const kolkataTime = new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" });
    const today = new Date(kolkataTime);
    const usageDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    const todayJobVisits = await prisma.userJobVisitLog.count({
      where: { userId: userIdStr, usageDate }
    });

    const responsePayload = {
      success: true,
      stats: {
        appliedCount,
        appliedThisWeek,
        appliedThisMonth,
        interviewCount,
        offerCount,
        savedCount,
        totalJobsCount,
        portalJobsCount,
        companyCareersCount,
        todayJobVisits,
        monetization: {
          isPro,
          todayResumeAnalysisCount: analysisUsed,
          weeklyResumeAnalysisCount: analysisUsed,
          weeklyAnalysisLimit: analysisLimit,
          remainingAnalyses: analysisLimit == null ? "Unlimited" : Math.max(0, analysisLimit - analysisUsed),
          availablePortals: isPro ? ["LinkedIn", "Wellfound", "Indeed", "Internshala", "Foundit", "Naukri", "Company Careers"] : ["LinkedIn", "Wellfound"],
          lockedPortalsCount: isPro ? 0 : 4,
        }
      },
    };

    if (redis) {
      try {
        // Cache stats for 5 minutes (300 seconds)
        await redis.set(cacheKey, JSON.stringify(responsePayload), "EX", 300);
      } catch (err) {
        console.warn("[Dashboard Stats API] Redis cache write error:", err);
      }
    }

    const response = NextResponse.json(responsePayload);
    response.headers.set('Cache-Control', 'private, max-age=300, stale-while-revalidate=600');
    return response;
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to fetch dashboard stats");
  }
}
