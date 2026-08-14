import { NextRequest, NextResponse } from "next/server";
import cloudinary from "@/lib/cloudinary";
import { parsePdf, parseDocx } from "@/lib/parser";
import { extractSkillsWithAI } from "@/lib/skills-extractor";
import { analyzeResume } from "@/lib/resume-intelligence";
import { extractProfileDetails } from "@/lib/profile-extractor";
import { prisma } from "@/lib/prisma";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const { user: mongoUser, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const userId = mongoUser.id;

    // Rate limit: 10 uploads per 15 minutes per user
    const rateLimitError = checkRateLimit(req, { limit: 10, windowMs: 15 * 60 * 1000, identifier: userId });
    if (rateLimitError) return rateLimitError;

    const formData = await req.formData();
    const file = formData.get("file") as File;
    const confirmOverwrite = formData.get("confirmOverwrite") === "true";

    if (!file) {
      return NextResponse.json({ success: false, step: "file_validation", error: "Please upload a valid resume file." }, { status: 400 });
    }

    const fileName = file.name || "";
    const extension = fileName.split(".").pop()?.toLowerCase();
    const allowedExtensions = ["pdf", "docx"];

    if (!extension || !allowedExtensions.includes(extension)) {
      return NextResponse.json({ success: false, step: "file_validation", error: "Please upload a valid resume file. Supported formats: PDF, DOCX." }, { status: 400 });
    }

    // Validate MIME type
    const allowedMimeTypes = [
      "application/pdf",
      "application/x-pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/msword",
      "application/octet-stream"
    ];
    if (file.type && !allowedMimeTypes.includes(file.type.toLowerCase())) {
      return NextResponse.json({ success: false, step: "file_validation", error: "Please upload a valid resume file." }, { status: 400 });
    }

    // Validate file size (max 10MB, min 50 bytes)
    const MAX_FILE_SIZE = 10 * 1024 * 1024;
    if (file.size <= 50 || file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ success: false, step: "file_validation", error: "Please upload a valid resume file (max 10MB)." }, { status: 400 });
    }

    let pgProfile = await prisma.profile.findUnique({
      where: { userId },
      include: { skills: true }
    });

    if (!pgProfile) {
      pgProfile = await prisma.profile.create({
        data: {
          user: { connect: { id: userId } },
          resumeText: "",
          resumeSkillMode: "merge",
          resumeCategory: "",
          resumeSummary: "",
        },
        include: { skills: true }
      });
    }

    // Check single active resume replacement confirmation
    if ((pgProfile.resumeUrl || pgProfile.resumeText) && !confirmOverwrite) {
      return NextResponse.json({
        success: false,
        code: "CONFIRM_REPLACE",
        error: "You already have an active resume uploaded. Uploading a new resume will replace your existing resume. Do you want to continue?",
        hasExisting: true,
      }, { status: 409 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    if (!buffer || buffer.length < 50) {
      return NextResponse.json({ success: false, step: "file_validation", error: "Please upload a valid resume file." }, { status: 400 });
    }

    // Binary Magic-Bytes Header Verification
    const isPdfMagic = buffer.length >= 4 && buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46; // %PDF-
    const isDocxMagic = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04; // PK\x03\x04

    if (extension === "pdf" && !isPdfMagic) {
      return NextResponse.json({ success: false, step: "file_validation", error: "Invalid PDF file structure. Magic header check failed." }, { status: 400 });
    }
    if (extension === "docx" && !isDocxMagic) {
      return NextResponse.json({ success: false, step: "file_validation", error: "Invalid DOCX file structure. Magic header check failed." }, { status: 400 });
    }

    // Validate text extraction BEFORE uploading to Cloudinary so corrupted/non-resume files are rejected without storing
    let extractedText = "";
    try {
      extractedText = extension === "pdf" ? await parsePdf(buffer) : await parseDocx(buffer);
    } catch (parseErr: any) {
      console.error("[Resume Upload] Parser error:", parseErr);
      return NextResponse.json({ success: false, step: "parser", error: parseErr?.message || "Please upload a valid text-based resume file (PDF or DOCX)." }, { status: 400 });
    }

    if (!extractedText || extractedText.trim().length < 100) {
      return NextResponse.json({ success: false, step: "parser", error: "Unable to read resume content. Please upload a text-based PDF or DOCX resume containing readable text." }, { status: 400 });
    }

    // MULTI-LAYER AI & HEURISTIC RESUME VALIDATION
    const { validateAndExtractResume } = await import("@/lib/resume-validator");
    const validation = await validateAndExtractResume(extractedText);

    if (!validation.isValid) {
      console.warn(`[Resume Upload Rejected] User: ${userId} | DocType: ${validation.documentType} | Confidence: ${validation.confidence.toFixed(2)} | Reason: ${validation.reason}`);
      return NextResponse.json({
        success: false,
        step: "resume_validation",
        error: validation.reason,
        isResume: false,
        confidence: validation.confidence,
        documentType: validation.documentType
      }, { status: 400 });
    }

    // ATOMIC DAILY USAGE CHECK & INCREMENT (Free 2/day · Pro Monthly 5/day · Pro Yearly 7/day)
    // Runs AFTER validation so invalid uploads never consume quota. If the
    // upload later fails, the quota is refunded via decrementUsage.
    const { checkResumeUploadEntitlement, RESUME_UPLOAD_FEATURE } = await import("@/lib/entitlements");
    const { usageService } = await import("@/lib/usageService");
    const usageCheck = await checkResumeUploadEntitlement(userId, mongoUser.clerkId || undefined);

    if (!usageCheck.allowed) {
      console.warn(`[Resume Upload Blocked] User: ${userId} | Code: ${usageCheck.code} | Reason: upload limit reached.`);
      return NextResponse.json({
        success: false,
        code: usageCheck.code,
        error: usageCheck.message,
        limit: usageCheck.limit ?? 2,
        used: usageCheck.used || 2,
        remaining: 0,
        upgradeRequired: usageCheck.code === "UPGRADE_TO_PRO",
      }, { status: 403 });
    }

    // ── Refund helper ────────────────────────────────────────────────────────
    // A failed upload must NOT consume the user's daily quota.
    const refundQuota = () => {
      usageService.decrementUsage(userId, RESUME_UPLOAD_FEATURE).catch((e: any) => {
        console.error("[Resume Upload] Failed to refund quota after failure:", e);
      });
    };

    // Generate safe, non-traversable storage filename
    const crypto = await import("crypto");
    const safeRandomKey = crypto.randomBytes(16).toString("hex");
    const safeStoragePublicId = `${userId}_${safeRandomKey}.${extension}`;

    let cloudinaryResult: any;
    try {
      cloudinaryResult = await new Promise<any>((resolve, reject) => {
        cloudinary.uploader
          .upload_stream(
            { resource_type: "raw", folder: "gohyred-resumes", public_id: safeStoragePublicId },
            (error, result) => { if (error) reject(error); else resolve(result); }
          )
          .end(buffer);
      });
    } catch (cloudErr: any) {
      console.error("[Resume Upload] Cloudinary error:", cloudErr);
      refundQuota();
      return NextResponse.json({ success: false, step: "cloudinary_upload", error: "Cloudinary upload failed" }, { status: 500 });
    }
    const resumeUrl = cloudinaryResult.secure_url;
    const { getAIConfig } = await import("@/lib/ai-provider");
    const rawConfig = await getAIConfig(
      userId,
      "resume-analyzer",
      mongoUser.clerkId || undefined,
      "gemini",
      true
    );

    let newSkills: { name: string; level: number }[] = [];
    try {
      newSkills = await extractSkillsWithAI(extractedText, rawConfig);
    } catch (skillsErr: any) {
      console.error("[Resume Upload] Skills error:", skillsErr);
      newSkills = [];
    }

    let intelligence;
    try {
      intelligence = analyzeResume(extractedText, newSkills.map(s => s.name));
    } catch (intErr: any) {
      console.error("[Resume Upload] Intelligence error:", intErr);
      intelligence = {
        category: "General Professional",
        suggestedRoles: [],
        resumeSummary: "",
        insights: { found: [], missing: [], tips: [] },
      };
    }

    const skillMode = pgProfile.resumeSkillMode || "merge";
    
    if (skillMode === "replace") {
      await prisma.profileSkill.deleteMany({ where: { profileId: pgProfile.id } });
      if (newSkills.length > 0) {
        await prisma.profileSkill.createMany({
          data: newSkills.map(s => ({
            profileId: pgProfile.id,
            name: s.name,
            level: s.level ?? 80
          }))
        });
      }
    } else {
      const newUniqueSkills = newSkills.filter(
        ns => !pgProfile!.skills.some(es => es.name.toLowerCase() === ns.name.toLowerCase())
      );
      if (newUniqueSkills.length > 0) {
        await prisma.profileSkill.createMany({
          data: newUniqueSkills.map(s => ({
            profileId: pgProfile.id,
            name: s.name,
            level: s.level ?? 80
          }))
        });
      }
    }

    const profileUpdate: any = {
      resumeUrl,
      resumeName: fileName,
      resumeUpdatedAt: new Date(),
      resumeText: extractedText,
      lastAnalyzedAt: new Date(),
      resumeCategory: intelligence.category,
      resumeSummary: intelligence.resumeSummary,
      suggestedRoles: intelligence.suggestedRoles,
      insightsFound: intelligence.insights.found,
      insightsMissing: intelligence.insights.missing,
      insightsTips: intelligence.insights.tips
    };

    try {
      const details = await extractProfileDetails(extractedText, rawConfig);
      if (details.bio) profileUpdate.bio = details.bio;
      if (details.phone && (!pgProfile.phone || pgProfile.phone === "+91 98765 43210")) {
        profileUpdate.phone = details.phone;
      }
      if (details.location && details.location.length < 60 && !pgProfile.location) profileUpdate.location = details.location;
      if (details.portfolioUrl && !pgProfile.portfolioUrl) profileUpdate.portfolioUrl = details.portfolioUrl;
      if (details.linkedinUrl && !pgProfile.linkedinUrl) profileUpdate.linkedinUrl = details.linkedinUrl;
      if (details.githubUrl && !pgProfile.githubUrl) profileUpdate.githubUrl = details.githubUrl;

      await prisma.profile.update({
        where: { id: pgProfile.id },
        data: profileUpdate
      });

      // Invalidate/clear old analysis for newly uploaded resume
      await prisma.resumeAnalysis.deleteMany({
        where: { profileId: pgProfile.id }
      });

      if (details.experiences && details.experiences.length > 0) {
        await prisma.workExperience.deleteMany({ where: { profileId: pgProfile.id } });
        await prisma.workExperience.createMany({
          data: details.experiences.map((exp: any) => ({
            profileId: pgProfile.id,
            company: exp.company || "",
            role: exp.role || "",
            period: exp.period || "",
            duration: exp.duration || "",
            description: exp.description || "",
            skills: exp.skills || [],
            companyColor: "#6366f1",
            logo: (exp.company || "C").charAt(0).toUpperCase()
          }))
        });
      }

      if (details.education && details.education.length > 0) {
        await prisma.education.deleteMany({ where: { profileId: pgProfile.id } });
        await prisma.education.createMany({
          data: details.education.map((edu: any) => ({
            profileId: pgProfile.id,
            school: edu.school || "",
            degree: edu.degree || "",
            period: edu.period || "",
            logo: (edu.school || "S").charAt(0).toUpperCase(),
            color: "#003580"
          }))
        });
      }

      if (details.projects && details.projects.length > 0) {
        await prisma.project.deleteMany({ where: { profileId: pgProfile.id } });
        await prisma.project.createMany({
          data: details.projects.map((proj: any) => ({
            profileId: pgProfile.id,
            name: proj.name || "",
            description: proj.description || "",
            tech: proj.tech || [],
            link: "#",
            stars: "0"
          }))
        });
      }
    } catch (extractErr) {
      console.error("[Resume Upload] Non-fatal: Failed to extract detailed profile sections:", extractErr);
      try {
        await prisma.profile.update({
          where: { id: pgProfile.id },
          data: profileUpdate
        });
      } catch (profileErr: any) {
        console.error("[Resume Upload] Fatal: Profile update failed:", profileErr);
        refundQuota();
        return NextResponse.json({ success: false, step: "profile_save", error: "Failed to save your resume. Please try again." }, { status: 500 });
      }
    }

    const updatedPgProfile = await prisma.profile.findUnique({
      where: { id: pgProfile.id },
      include: { skills: true }
    });

    // Increment resume upload usage count ONLY on successful completion
    await usageService.incrementUsage(userId, "resume-upload", mongoUser.clerkId || undefined);

    return NextResponse.json({
      success: true,
      data: {
        resumeUrl,
        resumeName: fileName,
        resumeUpdatedAt: updatedPgProfile!.resumeUpdatedAt,
        skillsExtracted: newSkills.length,
        extractedSkills: newSkills,
        skills: updatedPgProfile!.skills.map(s => ({ _id: s.id, name: s.name, level: s.level })),
        resumeCategory: updatedPgProfile!.resumeCategory,
        resumeSummary: updatedPgProfile!.resumeSummary,
        suggestedRoles: updatedPgProfile!.suggestedRoles,
        resumeInsights: {
          found: updatedPgProfile!.insightsFound,
          missing: updatedPgProfile!.insightsMissing,
          tips: updatedPgProfile!.insightsTips
        },
        lastAnalyzedAt: updatedPgProfile!.lastAnalyzedAt,
      },
    });
  } catch (err: unknown) {
    return safeErrorResponse(err, "Failed to process resume upload");
  }
}