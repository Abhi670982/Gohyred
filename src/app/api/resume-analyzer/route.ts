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
    const rateLimitError = checkRateLimit(req, { limit: 10, windowMs: 15 * 60 * 1000, identifier: mongoUser.id });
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

    // Check weekly resume analysis limit (Pro Monthly: 5/week, Pro Yearly: 7/week) BEFORE consuming slot
    const weeklyCheck = await usageService.checkWeeklyResumeAnalysisLimit(
      mongoUser.id,
      subscription.plan.planId
    );

    if (!weeklyCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: weeklyCheck.code || "WEEKLY_ANALYSIS_LIMIT_REACHED",
          error: weeklyCheck.message,
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { forceReanalyze = false, jobDescription = "" } = body;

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

    await usageService.incrementUsage(mongoUser.id, "resume-analyzer", mongoUser.clerkId || undefined);

    return NextResponse.json({ success: true, data: report, cached: false });
  } catch (err: unknown) {
    return safeErrorResponse(err, "Failed to analyze resume");
  }
}
