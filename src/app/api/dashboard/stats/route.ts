import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const userIdStr = user.id;

    const now = new Date();
    const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const oneMonthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
      appliedCount,
      appliedThisWeek,
      appliedThisMonth,
      interviewCount,
      offerCount,
      savedCount,
      totalJobsCount,
      portalJobsCount,
      companyCareersCount,
    ] = await Promise.all([
      prisma.application.count({ where: { userId: userIdStr } }),
      prisma.application.count({ where: { userId: userIdStr, appliedAt: { gte: oneWeekAgo } } }),
      prisma.application.count({ where: { userId: userIdStr, appliedAt: { gte: oneMonthAgo } } }),
      prisma.application.count({ where: { userId: userIdStr, status: "Interview" } }),
      prisma.application.count({ where: { userId: userIdStr, status: "Offer" } }),
      prisma.savedJob.count({ where: { userId: userIdStr } }),
      prisma.job.count({ where: { isActive: true } }),
      prisma.job.count({ where: { isActive: true, sourceCategory: "JOB_PORTAL" } }),
      prisma.job.count({ where: { isActive: true, sourceCategory: "COMPANY_CAREER" } }),
    ]);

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

    return NextResponse.json({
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
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to fetch dashboard stats");
  }
}
