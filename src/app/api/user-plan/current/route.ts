import { NextResponse } from 'next/server';
import {
  getCurrentPlan,
  hasProAccess,
  canUseResumeAI,
  canGenerateCoverLetter,
  canUseInterviewPrep,
  canUseSmartMatch,
  getAIUsage,
  getPlanDisplayName
} from '@/lib/subscription';
import { requireAuthUser, safeErrorResponse } from '@/lib/security';

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const { getPlanUsageSnapshot } = await import("@/lib/entitlements");

    const [
      plan,
      proAccess,
      resumeAIGate,
      coverLetterGate,
      interviewPrepGate,
      smartMatchGate,
      aiUsage,
      usageSnapshot
    ] = await Promise.all([
      getCurrentPlan(user.id),
      hasProAccess(user.id),
      canUseResumeAI(user.id),
      canGenerateCoverLetter(user.id),
      canUseInterviewPrep(user.id),
      canUseSmartMatch(user.id),
      getAIUsage(user.id),
      getPlanUsageSnapshot(user.id)
    ]);

    return NextResponse.json({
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
          canUseResumeAI: resumeAIGate.allowed,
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
      }
    });
  } catch (error) {
    return safeErrorResponse(error, "Failed to retrieve subscription details");
  }
}
