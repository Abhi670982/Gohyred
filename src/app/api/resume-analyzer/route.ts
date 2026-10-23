import { NextRequest, NextResponse } from "next/server";
import { getAIConfig } from "@/lib/ai-provider";
import { runFullAnalysis, computeResumeHash, validateAndCleanAIResponse } from "@/lib/resume-analyzer";
import { prisma } from "@/lib/prisma";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";
import { checkRateLimit } from "@/lib/rate-limit";
import { usageService } from "@/lib/usageService";

export const dynamic = "force-dynamic";

/**
 * POST /api/resume-analyzer
 * Access gate: Pro subscription OR BYOK configured.
 */
export async function POST(req: NextRequest) {
  try {
    const { user: mongoUser, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    // Rate limit: 10 analysis calls per 15 minutes per user
    const rateLimitError = await checkRateLimit(req, { limit: 10, windowMs: 15 * 60 * 1000, identifier: mongoUser.id });
    if (rateLimitError) return rateLimitError;

    const subscription = await prisma.subscription.findUnique({
      where: { userId: mongoUser.id },
      include: { plan: true },
    });
    const isPro =
      subscription &&
      (subscription.plan.planId === "pro_monthly" ||
        subscription.plan.planId === "pro_yearly") &&
      (subscription.status === "active" || subscription.status === "trialing");

    if (!isPro || !subscription?.plan?.planId) {
      return NextResponse.json(
        {
          success: false,
          code: "PRO_REQUIRED",
          error: "Resume Analyzer is available with Pro."
        },
        { status: 403 }
      );
    }


    const body = await req.json().catch(() => ({}));
    const { forceReanalyze = false, jobDescription = "" } = body;

    // Weekly quota check BEFORE running the analysis (peek only — the quota is
    // consumed atomically after the analysis succeeds, so failed runs never
    // burn an allowance). Resume Analysis and ATS Score are separate weekly
    // budgets (3/5 per week depending on plan).
    const {
      RESUME_ANALYSIS_FEATURE,
      ATS_SCORE_FEATURE,
    } = await import("@/lib/entitlements");
    const { usageService } = await import("@/lib/usageService");
    const { getPlanLimits } = await import("@/lib/plan-limits");

    const weekKey = usageService.getWeekDateString();
    // Resolve the actual plan limits from the subscription record.
    const { getCurrentSubscription } = await import("@/lib/subscription");
    const activeSub = await getCurrentSubscription(mongoUser.id);
    const realLimits = getPlanLimits(activeSub.plan);
    const analysisLimit = realLimits.resumeAnalysisPerWeek;
    const atsLimit = realLimits.atsPerWeek;

    const rawConfig = await getAIConfig(
      mongoUser.id,
      "resume-analyzer",
      mongoUser.clerkId || undefined,
      "gemini",
      true
    );

    if (!rawConfig.allowed) {
      return NextResponse.json(
        { success: false, code: "AI_LIMIT_REACHED", error: rawConfig.error },
        { status: 403 }
      );
    }


    const profile = await prisma.profile.findUnique({
      where: { userId: mongoUser.id },
      include: { resumeAnalysis: true },
    });

    if (!profile || !profile.resumeUrl || profile.resumeUrl.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "No resume found. Please upload a resume first." },
        { status: 404 }
      );
    }

    let resumeText = profile.resumeText || "";

    if (!resumeText) {
      const fileExt = (profile.resumeName || "").split(".").pop()?.toLowerCase() || "pdf";
      const response = await fetch(profile.resumeUrl);
      if (!response.ok) {
        return NextResponse.json(
          { success: false, error: "Failed to download resume file." },
          { status: 500 }
        );
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      const { parsePdf, parseDocx } = await import("@/lib/parser");
      resumeText = fileExt === "pdf" ? await parsePdf(buffer) : await parseDocx(buffer);
      await prisma.profile.update({
        where: { id: profile.id },
        data: { resumeText },
      });
    }

    const currentHash = computeResumeHash(resumeText);
    const normalizedJD = (jobDescription || "").trim();
    
    if (!forceReanalyze && profile.resumeAnalysis) {
      const cachedHash = profile.resumeAnalysis.resumeHash;
      const cachedJD = (profile.resumeAnalysis.targetJobDescription || "").trim();
      const cachedJson = profile.resumeAnalysis.analysisJson as any;
      const isNewSchema = cachedJson && typeof cachedJson === "object" && "scores" in cachedJson && "experienceAnalysis" in cachedJson;

      if (cachedHash === currentHash && cachedJD === normalizedJD && isNewSchema) {
        const sanitizedJson = validateAndCleanAIResponse(profile.resumeAnalysis.analysisJson);
        return NextResponse.json({
          success: true,
          data: sanitizedJson,
          cached: true,
        });
      }
    }

    // Weekly quota peek — only NEW analyses consume the budget, cached results
    // (above) are always free. Quota is consumed atomically after success.
    const analysisUsed = await usageService.getUsageForPeriod(
      mongoUser.id,
      RESUME_ANALYSIS_FEATURE,
      weekKey
    );
    const atsUsed = await usageService.getUsageForPeriod(
      mongoUser.id,
      ATS_SCORE_FEATURE,
      weekKey
    );

    if (analysisLimit != null && analysisUsed >= analysisLimit) {
      return NextResponse.json(
        {
          success: false,
          code: "PRO_ANALYSIS_LIMIT_REACHED",
          error:
            "You've used your weekly Resume Analysis allowance. Your allowance resets Monday — try again later.",
          limit: analysisLimit,
          used: analysisUsed,
          remaining: 0,
        },
        { status: 403 }
      );
    }

    if (atsLimit != null && atsUsed >= atsLimit) {
      return NextResponse.json(
        {
          success: false,
          code: "PRO_ATS_LIMIT_REACHED",
          error:
            "You've used your weekly ATS Score allowance. Your allowance resets Monday — try again later.",
          limit: atsLimit,
          used: atsUsed,
          remaining: 0,
        },
        { status: 403 }
      );
    }

    const report = await runFullAnalysis(resumeText, rawConfig, normalizedJD);

    await prisma.resumeAnalysis.upsert({
      where: { profileId: profile.id },
      update: {
        analysisJson: report as any,
        overallScore: report.overallScore,
        atsScore: report.atsScore,
        resumeHash: currentHash,
        targetJobDescription: normalizedJD || null,
      },
      create: {
        profileId: profile.id,
        userId: mongoUser.id,
        analysisJson: report as any,
        overallScore: report.overallScore,
        atsScore: report.atsScore,
        resumeHash: currentHash,
        targetJobDescription: normalizedJD || null,
      },
    });

    // Consume the weekly budgets atomically only AFTER a successful analysis.
    if (analysisLimit != null) {
      await usageService.atomicIncrement(
        mongoUser.id,
        RESUME_ANALYSIS_FEATURE,
        mongoUser.clerkId || undefined,
        analysisLimit,
        weekKey
      );
    }
    if (atsLimit != null) {
      await usageService.atomicIncrement(
        mongoUser.id,
        ATS_SCORE_FEATURE,
        mongoUser.clerkId || undefined,
        atsLimit,
        weekKey
      );
    }

    return NextResponse.json({ success: true, data: report, cached: false });
  } catch (err: unknown) {
    return safeErrorResponse(err, "Failed to analyze resume");
  }
}
