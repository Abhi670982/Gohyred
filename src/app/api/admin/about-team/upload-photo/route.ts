import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import cloudinary from "@/lib/cloudinary";
import { TEAM_PHOTO_MIME_TYPES, TEAM_PHOTO_MAX_BYTES } from "@/lib/about-team-validation";

export const dynamic = "force-dynamic";

// POST /api/admin/about-team/upload-photo
// Uploads a team member profile photo to Cloudinary (existing storage infra).
// Pattern mirrors /api/admin/promotions/upload-logo.
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json(
        { success: false, error: "No image file provided" },
        { status: 400 }
      );
    }

    if (!TEAM_PHOTO_MIME_TYPES.includes(file.type as (typeof TEAM_PHOTO_MIME_TYPES)[number])) {
      return NextResponse.json(
        {
          success: false,
          error: `Invalid file type (${file.type}). Allowed types: PNG, JPEG, WebP. Raw SVG is rejected for security.`,
        },
        { status: 400 }
      );
    }

    if (file.size > TEAM_PHOTO_MAX_BYTES) {
      return NextResponse.json(
        { success: false, error: "File size exceeds 5MB limit" },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const uploadResult = await new Promise<any>((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          {
            folder: "gohyred-about-team",
            resource_type: "image",
            transformation: [{ width: 600, height: 600, crop: "limit", quality: "auto:good" }],
          },
          (error, result) => {
            if (error) {
              console.error("[Team Photo Upload] Cloudinary error:", error);
              reject(error);
            } else {
              resolve(result);
            }
          }
        )
        .end(buffer);
    });

    return NextResponse.json({
      success: true,
      url: uploadResult.secure_url,
      publicId: uploadResult.public_id,
    });
  } catch (error: any) {
    console.error("[Team Photo Upload] Error:", error?.message || error);
    return safeErrorResponse(error, "Failed to upload team photo");
  }
}
