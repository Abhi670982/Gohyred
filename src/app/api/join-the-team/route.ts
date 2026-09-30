import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import cloudinary from "@/lib/cloudinary";
import { checkRateLimit } from "@/lib/rate-limit";
import { enforceIpRateLimit } from "@/lib/security/rate-limit";
import { assertTrustedOrigin } from "@/lib/security/origin";
import { safeErrorResponse } from "@/lib/security/require-auth";
import { sendTeamApplicationEmails } from "@/lib/notifications/team-application-email";
import {
  sanitizeText,
  validateEmail,
  validateGraduationYear,
  validateOptionalUrl,
  validatePhone,
  validateRequiredText,
  validateRole,
  APP_COLLEGE_MAX,
  APP_COURSE_MAX,
  APP_EXPERIENCE_MAX,
  APP_INTRODUCTION_MAX,
  APP_LOCATION_MAX,
  APP_NAME_MAX,
  APP_RESUME_MAX_BYTES,
  APP_RESUME_MIME_TYPES,
} from "@/lib/team-application-validation";

export const dynamic = "force-dynamic";

// How long between two submissions from the same email before the second is
// treated as a duplicate and rejected (server-side anti-spam gate).
const DUPLICATE_WINDOW_MS = 30 * 60 * 1000;

function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function extractClientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "127.0.0.1"
  );
}

function getField(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  return typeof value === "string" ? value : null;
}

function looksLikePdfMagic(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x25 && // %
    buffer[1] === 0x50 && // P
    buffer[2] === 0x44 && // D
    buffer[3] === 0x46 //   F
  );
}

function looksLikeDocxMagic(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 && // P
    buffer[1] === 0x4b && // K
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  );
}

async function uploadResume(buffer: Buffer): Promise<{ url: string; publicId: string }> {
  // The public_id deliberately has NO file extension: this Cloudinary account's
  // delivery ACL rejects any asset whose URL/format resolves to application/pdf,
  // so `.pdf`-suffixed resumes 401 on every CDN fetch. Extensionless raw files
  // are served as application/octet-stream, letting us re-type them on our side.
  const safePublicId = `team_${randomBytes(16).toString("hex")}`;
  return new Promise<{ url: string; publicId: string }>((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          resource_type: "raw",
          folder: "gohyred-team-resumes",
          public_id: safePublicId,
        },
        (error, result) => {
          if (error || !result) {
            reject(error || new Error("Cloudinary upload failed"));
          } else {
            resolve({ url: result.secure_url, publicId: result.public_id });
          }
        }
      )
      .end(buffer);
  });
}

export async function POST(req: NextRequest) {
  try {
    // CSRF: this is an unauthenticated public form that writes to the
    // application database, so a cross-site submission must not be able to
    // drive it.
    const csrf = assertTrustedOrigin(req);
    if (csrf) return csrf;

    const formData = await req.formData();

    // ── Honeypot trap: bots fill hidden fields; humans don't. ──────────────
    // Silently return success so bots learn nothing.
    if (getField(formData, "companyName")?.trim()) {
      return NextResponse.json({ success: true, id: "acknowledged" });
    }

    // ── Rate limiting: per-source IP AND per-email fingerprint ─────────────
    // Two independent budgets, so neither rotating the IP nor rotating the
    // submitted address walks past the limit. Both are Redis-backed and keyed
    // on the TRUSTED client IP.
    const emailRaw = getField(formData, "email") || "";
    const fingerprint = sha256Hex(`${emailRaw.trim().toLowerCase()}|${extractClientIp(req)}`);
    const ipLimit = await enforceIpRateLimit({ req, bucket: "join-team-ip", rule: "joinTeam" });
    if (ipLimit) return ipLimit;
    const subjectLimit = await checkRateLimit(req, {
      limit: 3,
      windowMs: 15 * 60 * 1000,
      identifier: `join-the-team:${fingerprint}`,
    });
    if (subjectLimit) return subjectLimit;

    // ── Strict server-side validation (same source of truth as the form) ──
    const name = validateRequiredText(getField(formData, "fullName"), "Full name", APP_NAME_MAX);
    if (!name.ok) return NextResponse.json({ success: false, error: name.error }, { status: 400 });

    const email = validateEmail(emailRaw);
    if (!email.ok) return NextResponse.json({ success: false, error: email.error }, { status: 400 });

    const phone = validatePhone(getField(formData, "phone"));
    if (!phone.ok) return NextResponse.json({ success: false, error: phone.error }, { status: 400 });

    const role = validateRole(getField(formData, "role"));
    if (!role.ok) return NextResponse.json({ success: false, error: role.error }, { status: 400 });

    const college = validateRequiredText(getField(formData, "college"), "College / University", APP_COLLEGE_MAX);
    if (!college.ok) return NextResponse.json({ success: false, error: college.error }, { status: 400 });

    const course = validateRequiredText(getField(formData, "course"), "Course / Degree", APP_COURSE_MAX);
    if (!course.ok) return NextResponse.json({ success: false, error: course.error }, { status: 400 });

    const graduationYear = validateGraduationYear(getField(formData, "graduationYear"));
    if (!graduationYear.ok) return NextResponse.json({ success: false, error: graduationYear.error }, { status: 400 });

    const location = sanitizeText(getField(formData, "location"), APP_LOCATION_MAX);
    if (!location.ok) return NextResponse.json({ success: false, error: location.error }, { status: 400 });

    const linkedin = validateOptionalUrl(getField(formData, "linkedinUrl"));
    if (!linkedin.ok) return NextResponse.json({ success: false, error: `LinkedIn: ${linkedin.error}` }, { status: 400 });

    const github = validateOptionalUrl(getField(formData, "githubUrl"));
    if (!github.ok) return NextResponse.json({ success: false, error: `GitHub: ${github.error}` }, { status: 400 });

    const portfolio = validateOptionalUrl(getField(formData, "portfolioUrl"));
    if (!portfolio.ok) return NextResponse.json({ success: false, error: `Portfolio: ${portfolio.error}` }, { status: 400 });

    const experience = sanitizeText(getField(formData, "experience"), APP_EXPERIENCE_MAX);
    if (!experience.ok) return NextResponse.json({ success: false, error: experience.error }, { status: 400 });

    const introduction = sanitizeText(getField(formData, "introduction"), APP_INTRODUCTION_MAX);
    if (!introduction.ok) return NextResponse.json({ success: false, error: introduction.error }, { status: 400 });

    // ── Duplicate submission gate (recent application with same email) ─────
    const duplicateCutoff = new Date(Date.now() - DUPLICATE_WINDOW_MS);
    const recentDuplicate = await prisma.teamApplication.findFirst({
      where: { email: email.value, createdAt: { gte: duplicateCutoff } },
      select: { id: true },
    });
    if (recentDuplicate) {
      return NextResponse.json(
        { success: false, error: "You've already submitted an application recently. We'll be in touch soon." },
        { status: 429 }
      );
    }

    // ── Optional resume: strict file validation → Cloudinary ───────────────
    let resumeUrl: string | null = null;
    let resumePublicId: string | null = null;
    let resumeFileName: string | null = null;

    const fileEntry = formData.get("resume");
    if (fileEntry && fileEntry instanceof File && fileEntry.size > 0) {
      const file = fileEntry as File;
      const fileName = file.name || "";
      const extension = fileName.split(".").pop()?.toLowerCase() || "";
      if (!["pdf", "docx"].includes(extension)) {
        return NextResponse.json(
          { success: false, error: "Resume must be a PDF or DOCX file." },
          { status: 400 }
        );
      }
      if (file.type && !APP_RESUME_MIME_TYPES.includes(file.type.toLowerCase() as (typeof APP_RESUME_MIME_TYPES)[number])) {
        return NextResponse.json(
          { success: false, error: "Resume file type is not supported. Upload a PDF or DOCX." },
          { status: 400 }
        );
      }
      if (file.size <= 50 || file.size > APP_RESUME_MAX_BYTES) {
        return NextResponse.json(
          { success: false, error: "Resume must be between 50 bytes and 10 MB." },
          { status: 400 }
        );
      }

      const bytes = await file.arrayBuffer();
      const buffer = Buffer.from(bytes);
      const isPdf = extension === "pdf" && looksLikePdfMagic(buffer);
      const isDocx = extension === "docx" && looksLikeDocxMagic(buffer);
      if (!isPdf && !isDocx) {
        return NextResponse.json(
          { success: false, error: "Resume file appears corrupted or is not a valid PDF/DOCX." },
          { status: 400 }
        );
      }

      const uploaded = await uploadResume(buffer);
      resumeUrl = uploaded.url;
      resumePublicId = uploaded.publicId;
      resumeFileName = fileName;
    }

    // ── Persist the application (single create, single DB write) ──────────
    const application = await prisma.teamApplication.create({
      data: {
        fullName: name.value,
        email: email.value,
        phone: phone.value,
        role: role.value,
        college: college.value,
        course: course.value,
        graduationYear: graduationYear.value,
        location: location.value || null,
        linkedinUrl: linkedin.normalized,
        githubUrl: github.normalized,
        portfolioUrl: portfolio.normalized,
        experience: experience.value || null,
        introduction: introduction.value || null,
        resumeUrl,
        resumePublicId,
        resumeFileName,
        // status always defaults to NEW server-side; never accepted from input.
      },
    });

    // ── Best-effort notifications AFTER persistence. Never blocks success. ─
    try {
      await sendTeamApplicationEmails({
        id: application.id,
        fullName: application.fullName,
        email: application.email,
        phone: application.phone,
        role: application.role,
        college: application.college,
        course: application.course,
        graduationYear: application.graduationYear,
        location: application.location,
        linkedinUrl: application.linkedinUrl,
        githubUrl: application.githubUrl,
        portfolioUrl: application.portfolioUrl,
        experience: application.experience,
        introduction: application.introduction,
        resumeUrl: application.resumeUrl,
        resumeFileName: application.resumeFileName,
        createdAt: application.createdAt,
      });
    } catch (error) {
      console.error("[Join Our Team] Email dispatch failed (application saved):", error);
    }

    return NextResponse.json({ success: true, id: application.id });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Something went wrong. Please try again.");
  }
}