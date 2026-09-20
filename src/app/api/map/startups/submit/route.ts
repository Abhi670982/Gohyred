import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";
import cloudinary from "@/lib/cloudinary";
import { SECTORS } from "@/lib/startup-radar/constants";

export const dynamic = "force-dynamic";

const ALLOWED_LOGO_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
const CURRENT_YEAR = new Date().getFullYear();
const VALID_CATEGORIES = SECTORS.filter(s => s !== 'All Sectors');

/**
 * Normalizes a URL for robust duplicate detection (strips protocol, www prefix, trailing slashes)
 */
function normalizeUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  let cleaned = rawUrl.trim().toLowerCase();
  cleaned = cleaned.replace(/^https?:\/\//, '');
  cleaned = cleaned.replace(/^www\./, '');
  cleaned = cleaned.replace(/\/+$/, '');
  return cleaned;
}

export async function POST(req: NextRequest) {
  try {
    // 1. Server-side Authentication Gate
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    // 2. Parse Multipart Form Data
    const formData = await req.formData();

    const name = (formData.get("name") as string || "").trim();
    const website = (formData.get("website") as string || "").trim();
    const hiringUrl = (formData.get("hiringUrl") as string || "").trim();
    const description = (formData.get("description") as string || "").trim();
    const category = (formData.get("category") as string || "").trim();
    const location = (formData.get("location") as string || "").trim();
    const foundedYearStr = (formData.get("foundedYear") as string || "").trim();
    const email = (formData.get("email") as string || "").trim().toLowerCase();
    const logoFile = formData.get("logo") as File | null;

    // 3. Server-side Input Validation
    // Name
    if (!name || name.length < 2 || name.length > 100) {
      return NextResponse.json(
        { success: false, error: "Startup name is required and must be between 2 and 100 characters." },
        { status: 400 }
      );
    }

    // Website
    if (!website || website.length > 500 || !/^https?:\/\//i.test(website)) {
      return NextResponse.json(
        { success: false, error: "A valid website URL starting with http:// or https:// is required." },
        { status: 400 }
      );
    }
    try {
      new URL(website);
    } catch {
      return NextResponse.json(
        { success: false, error: "Please enter a valid website URL." },
        { status: 400 }
      );
    }

    // Optional Hiring URL
    if (hiringUrl) {
      if (hiringUrl.length > 500 || !/^https?:\/\//i.test(hiringUrl)) {
        return NextResponse.json(
          { success: false, error: "Hiring link must be a valid URL starting with http:// or https://." },
          { status: 400 }
        );
      }
      try {
        new URL(hiringUrl);
      } catch {
        return NextResponse.json(
          { success: false, error: "Please enter a valid hiring URL." },
          { status: 400 }
        );
      }
    }

    // Description
    if (!description || description.length < 20 || description.length > 500) {
      return NextResponse.json(
        { success: false, error: "Short description is required and must be between 20 and 500 characters." },
        { status: 400 }
      );
    }

    // Category
    if (!category || !VALID_CATEGORIES.includes(category)) {
      return NextResponse.json(
        { success: false, error: "Please select a valid sector/category." },
        { status: 400 }
      );
    }

    // Optional Location
    if (location && location.length > 100) {
      return NextResponse.json(
        { success: false, error: "Location cannot exceed 100 characters." },
        { status: 400 }
      );
    }

    // Optional Founded Year
    let foundedYear: number | null = null;
    if (foundedYearStr) {
      const yearNum = parseInt(foundedYearStr, 10);
      if (isNaN(yearNum) || yearNum < 1800 || yearNum > CURRENT_YEAR) {
        return NextResponse.json(
          { success: false, error: `Founded year must be between 1800 and ${CURRENT_YEAR}.` },
          { status: 400 }
        );
      }
      foundedYear = yearNum;
    }

    // Submitter Email
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid submitter email address." },
        { status: 400 }
      );
    }

    // Logo File Validation
    if (logoFile && logoFile.size > 0) {
      if (!ALLOWED_LOGO_TYPES.includes(logoFile.type.toLowerCase())) {
        return NextResponse.json(
          { success: false, error: "Invalid logo file type. Only JPG, PNG, and WebP images are allowed." },
          { status: 400 }
        );
      }
      if (logoFile.size > MAX_LOGO_SIZE_BYTES) {
        return NextResponse.json(
          { success: false, error: "Logo file size cannot exceed 2 MB." },
          { status: 400 }
        );
      }
    }

    // 4. Multi-Layer Duplicate Website URL Detection
    const normalizedInputWebsite = normalizeUrl(website);

    // Exact candidate permutations that normalizeUrl() maps to normalizedInputWebsite
    const candidateUrls = [
      `https://${normalizedInputWebsite}`,
      `http://${normalizedInputWebsite}`,
      `https://www.${normalizedInputWebsite}`,
      `http://www.${normalizedInputWebsite}`,
      `https://${normalizedInputWebsite}/`,
      `http://${normalizedInputWebsite}/`,
      `https://www.${normalizedInputWebsite}/`,
      `http://www.${normalizedInputWebsite}/`,
      normalizedInputWebsite,
    ];

    // Check existing submissions (PENDING or APPROVED)
    const duplicateSubmission = await prisma.startupSubmission.findFirst({
      where: {
        status: { in: ['PENDING', 'APPROVED'] },
        website: { in: candidateUrls, mode: 'insensitive' },
      },
      select: { id: true },
    });

    if (duplicateSubmission) {
      return NextResponse.json(
        { success: false, error: "A startup with this website URL has already been submitted and is pending or approved." },
        { status: 409 }
      );
    }

    // Check existing public Startup Radar startups
    const duplicateStartup = await prisma.startup.findFirst({
      where: {
        OR: [
          { website: { in: candidateUrls, mode: 'insensitive' } },
          { domain: { in: [normalizedInputWebsite, `www.${normalizedInputWebsite}`], mode: 'insensitive' } },
        ],
      },
      select: { id: true },
    });

    if (duplicateStartup) {
      return NextResponse.json(
        { success: false, error: "This startup website is already listed in the Startup Radar directory." },
        { status: 409 }
      );
    }

    // 5. Logo File Cloudinary Upload (if provided)
    let logoUrl: string | null = null;
    if (logoFile && logoFile.size > 0) {
      try {
        const bytes = await logoFile.arrayBuffer();
        const buffer = Buffer.from(bytes);

        const cloudinaryResult = await new Promise<any>((resolve, reject) => {
          cloudinary.uploader
            .upload_stream(
              {
                folder: "gohyred-startup-logos",
                resource_type: "image",
                transformation: [{ width: 400, height: 400, crop: "limit" }],
              },
              (error, result) => {
                if (error) {
                  console.error("[Startup Logo Upload] Cloudinary error:", error);
                  reject(error);
                } else {
                  resolve(result);
                }
              }
            )
            .end(buffer);
        });
        logoUrl = cloudinaryResult.secure_url;
      } catch (uploadErr) {
        console.error("[Startup Submission] Cloudinary logo upload failed:", uploadErr);
        return NextResponse.json(
          { success: false, error: "Failed to upload logo image. Please try again." },
          { status: 500 }
        );
      }
    }

    // 6. Persist Pending Submission in Database
    const submission = await prisma.startupSubmission.create({
      data: {
        startupName: name,
        website,
        hiringUrl: hiringUrl || null,
        shortDescription: description,
        category,
        location: location || null,
        foundedYear,
        submitterEmail: email,
        logoUrl,
        status: "PENDING",
        userId: user.id
      }
    });

    return NextResponse.json({
      success: true,
      message: "Your startup submission has been received and is pending admin review.",
      data: {
        id: submission.id,
        startupName: submission.startupName,
        status: submission.status,
        createdAt: submission.createdAt
      }
    });

  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to submit startup");
  }
}
