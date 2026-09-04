import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getRedisClient } from "@/lib/queue";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";
import {
  getCurrentPlan,
  hasProAccess,
  canUseResumeAI,
  canGenerateCoverLetter,
  canUseInterviewPrep,
  canUseSmartMatch,
  getAIUsage,
  getPlanDisplayName
} from "@/lib/subscription";
import { getPlanUsageSnapshot } from "@/lib/entitlements";
import { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

function mapActivity(a: any) {
  if (!a) return null;
  return {
    _id: a.id,
    userId: a.userId,
    type: a.type,
    jobId: a.jobId,
    jobTitle: a.jobTitle,
    company: a.company,
    details: a.details,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt
  };
}

export async function GET() {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const userIdStr = user.id;

    // --- REDIS CACHE CHECK ---
    const redis = getRedisClient();
    const cacheKey = `dashboard:user:${userIdStr}`;
    if (redis) {
      try {
        const cached = await redis.get(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          const response = NextResponse.json(parsed);
          // Set Cache-Control for Vercel Edge caching
          response.headers.set('Cache-Control', 'private, max-age=300, stale-while-revalidate=600');
          return response;
        }
      } catch (err) {
        console.warn("[Dashboard API] Redis cache read error:", err);
      }
    }
    // -------------------------

    const kolkataTime = new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" });
    const today = new Date(kolkataTime);
    const usageDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    const [
      profile,
      savedCount,
      visitedJobs,
      appliedCountResult,
      rawActivities,
      plan,
      proAccess,
      resumeAIGate,
      coverLetterGate,
      interviewPrepGate,
      smartMatchGate,
      aiUsage,
      usageSnapshot,
      todayJobVisits,
      careersCount,
      portalCount
    ] = await Promise.all([
      // 1. Profile with skills
      prisma.profile.findUnique({
        where: { userId: userIdStr },
        include: { skills: true }
      }),
      // 2. Saved count
      prisma.savedJob.count({
        where: { userId: userIdStr }
      }),
      // 3. Visited jobs — use groupBy count instead of loading entire array
      prisma.activity.groupBy({
        by: ["jobId"],
        where: { userId: userIdStr, type: "viewed", jobId: { not: null } },
        _count: { jobId: true }
      }),
      // 4. Applied count
      prisma.application.count({
        where: { userId: userIdStr }
      }),
      // 5. Activities — limit to 20 most recent, not the entire history
      prisma.activity.findMany({
        where: { userId: userIdStr },
        orderBy: { createdAt: "desc" },
        take: 20
      }),
      // 6. Current Plan details
      getCurrentPlan(userIdStr),
      // 7. Pro Access details
      hasProAccess(userIdStr),
      // 8. AI Resume gate
      canUseResumeAI(userIdStr),
      // 9. Cover Letter gate
      canGenerateCoverLetter(userIdStr),
      // 10. Interview Prep gate
      canUseInterviewPrep(userIdStr),
      // 11. Smart Match gate
      canUseSmartMatch(userIdStr),
      // 12. AI Usage stats
      getAIUsage(userIdStr),
      // 13. Usage Snapshot details
      getPlanUsageSnapshot(userIdStr),
      // 14. Today job visits logs
      prisma.userJobVisitLog.count({
        where: { userId: userIdStr, usageDate }
      }),
      // 15 & 16. Job counts — direct Prisma counts are reliable in all environments
      prisma.job.count({
        where: {
          isActive: true,
          OR: [
            { source: "careers" },
            { sourceCategory: "COMPANY_CAREER" }
          ]
        }
      }),
      prisma.job.count({
        where: { isActive: true, sourceCategory: "JOB_PORTAL" }
      })
    ]);

    const visitedCount = visitedJobs.length; // groupBy returns one row per distinct jobId
    const appliedCount = appliedCountResult || 0;

    // Seeding activities if not present
    let activities = rawActivities;
    if (activities.length === 0) {
      const seedActivities: Prisma.ActivityCreateManyInput[] = [];

      const apps = await prisma.application.findMany({
        where: { userId: userIdStr },
        include: {
          job: {
            select: { title: true, company: true }
          }
        }
      });
      for (const app of apps) {
        seedActivities.push({
          userId: userIdStr,
          type: "applied",
          jobId: app.jobId,
          jobTitle: app.job?.title || "Unknown Position",
          company: app.job?.company || "Unknown Company",
          createdAt: app.appliedAt || app.createdAt,
        });

        if (app.status === "Interview") {
          seedActivities.push({
            userId: userIdStr,
            type: "interview",
            jobId: app.jobId,
            jobTitle: app.job?.title || "Unknown Position",
            company: app.job?.company || "Unknown Company",
            createdAt: app.updatedAt || app.appliedAt,
          });
        } else if (app.status === "Offer") {
          seedActivities.push({
            userId: userIdStr,
            type: "offer",
            jobId: app.jobId,
            jobTitle: app.job?.title || "Unknown Position",
            company: app.job?.company || "Unknown Company",
            createdAt: app.updatedAt || app.appliedAt,
          });
        } else if (app.status === "Rejected") {
          seedActivities.push({
            userId: userIdStr,
            type: "rejected",
            jobId: app.jobId,
            jobTitle: app.job?.title || "Unknown Position",
            company: app.job?.company || "Unknown Company",
            createdAt: app.updatedAt || app.appliedAt,
          });
        }
      }

      const saved = await prisma.savedJob.findMany({
        where: { userId: userIdStr },
        include: {
          job: {
            select: { title: true, company: true }
          }
        }
      });
      for (const s of saved) {
        seedActivities.push({
          userId: userIdStr,
          type: "saved",
          jobId: s.jobId,
          jobTitle: s.job?.title || "Unknown Position",
          company: s.job?.company || "Unknown Company",
          createdAt: s.savedAt || s.createdAt,
        });
      }

      if (profile) {
        if (profile.resumeUrl) {
          seedActivities.push({
            userId: userIdStr,
            type: "updated_resume",
            details: "Uploaded and processed resume",
            createdAt: profile.resumeUpdatedAt || profile.createdAt,
          });
        }
        if (profile.isOnboarded) {
          seedActivities.push({
            userId: userIdStr,
            type: "updated_profile",
            details: "Completed profile onboarding",
            createdAt: profile.updatedAt,
          });
        }
      }

      if (seedActivities.length === 0) {
        seedActivities.push({
          userId: userIdStr,
          type: "updated_profile",
          details: "Registered and signed in to Gohyred",
          createdAt: user.createdAt || new Date(),
        });
      }

      if (seedActivities.length > 0) {
        await prisma.activity.createMany({
          data: seedActivities
        });

        activities = await prisma.activity.findMany({
          where: { userId: userIdStr },
          orderBy: { createdAt: "desc" }
        });
      }
    }

    // Chart Data — query DB directly for last 7 days instead of filtering all activities in JS
    const sevenDaysAgo = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    const recentViewedActivities = await prisma.activity.findMany({
      where: {
        userId: userIdStr,
        type: "viewed",
        jobId: { not: null },
        createdAt: { gte: sevenDaysAgo }
      },
      select: { jobId: true, createdAt: true }
    });

    const daysOfWeek = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const chartData = [];
    const now = new Date();

    for (let i = 6; i >= 0; i--) {
      const targetDate = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const dayName = daysOfWeek[targetDate.getDay()];
      const dayStart = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 0, 0, 0);
      const dayEnd = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 23, 59, 59);

      const dayViews = recentViewedActivities.filter(act => {
        const d = new Date(act.createdAt);
        return d >= dayStart && d <= dayEnd;
      });

      const uniqueJobIds = new Set(dayViews.map(act => act.jobId!));
      chartData.push({ day: dayName, visited: uniqueJobIds.size });
    }

    const mappedActivities = activities.slice(0, 15).map(mapActivity);

    const mappedProfile = profile ? {
      _id: profile.id,
      userId: profile.userId,
      skills: profile.skills.map(s => ({ _id: s.id, name: s.name, level: s.level })),
      headline: profile.headline,
      bio: profile.bio,
      location: profile.location,
      experience: profile.experience,
      resumeUrl: profile.resumeUrl,
      resumeName: profile.resumeName,
      resumeUpdatedAt: profile.resumeUpdatedAt,
      phone: profile.phone,
      portfolioUrl: profile.portfolioUrl,
      githubUrl: profile.githubUrl,
      linkedinUrl: profile.linkedinUrl,
      isOnboarded: profile.isOnboarded,
      resumeCategory: profile.resumeCategory,
      resumeSummary: profile.resumeSummary,
      suggestedRoles: profile.suggestedRoles,
      lastAnalyzedAt: profile.lastAnalyzedAt,
      resumeInsights: {
        found: profile.insightsFound,
        missing: profile.insightsMissing,
        tips: profile.insightsTips
      },
      resumeSkillMode: profile.resumeSkillMode,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt
    } : null;

    // Legacy shape calculation for compatibility
    const legacyTodayUsage = Object.values(usageSnapshot.featureUsage).reduce(
      (sum: number, v) => sum + (v as number),
      0
    );

    const responsePayload = {
      success: true,
      user,
      profile: mappedProfile,
      stats: {
        visitedCount,
        skillsCount: profile?.skills?.length || 0,
        savedCount,
        appliedCount,
        todayJobVisits,
      },
      recentActivities: mappedActivities,
      chartData,
      totalCount: careersCount + portalCount,
      subscription: {
        planId: plan.planId,
        planName: getPlanDisplayName(plan.planId),
        status: plan.status,
        interval: plan.interval,
        currentPeriodEnd: plan.currentPeriodEnd,
        cancelAtPeriodEnd: plan.cancelAtPeriodEnd,
        paymentProvider: plan.paymentProvider,
        customerId: plan.customerId,
        providerSubscriptionId: plan.providerSubscriptionId,
        features: {
          hasProAccess: proAccess,
          canUseResumeAI: smartMatchGate.allowed,
          canGenerateCoverLetter: coverLetterGate.allowed,
          canUseInterviewPrep: interviewPrepGate.allowed,
          canUseSmartMatch: smartMatchGate.allowed,
        },
        usage: {
          aiOperations: {
            used: aiUsage.used,
            limit: aiUsage.limit,
          },
          savedJobs: usageSnapshot.savedJobs,
          daily: usageSnapshot.daily,
          weekly: usageSnapshot.weekly,
        },
      },
      usage: {
        ...usageSnapshot,
        todayUsage: legacyTodayUsage,
        limit: usageSnapshot.daily.jobs.limit,
        matchSkillsLimit: usageSnapshot.daily.matchMySkills.limit,
        usageDate: usageSnapshot.usageDate,
      }
    };

    if (redis) {
      try {
        // Cache dashboard for 5 minutes (300 seconds)
        await redis.set(cacheKey, JSON.stringify(responsePayload), "EX", 300);
      } catch (err) {
        console.warn("[Dashboard API] Redis cache write error:", err);
      }
    }

    const response = NextResponse.json(responsePayload);
    response.headers.set('Cache-Control', 'private, max-age=300, stale-while-revalidate=600');
    return response;
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load dashboard data");
  }
}
