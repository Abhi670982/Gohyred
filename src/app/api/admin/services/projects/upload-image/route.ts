import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import cloudinary from "@/lib/cloudinary";
import {
  SERVICES_IMAGE_MIME_TYPES,
  SERVICES_IMAGE_MAX_BYTES,
} from "@/lib/services-validation";

export const dynamic = "force-dynamic";

// POST /api/admin/services/projects/upload-image
// Uploads a project screenshot to Cloudinary (existing storage infra).
// Pattern mirrors /api/admin/about-team/upload-photo.
export async function POST(req: NextRequest) {
  try {
    const { errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json(
        { success: false, error: "No image file provided" },
        { status: 400 }
      );
    }

    if (!SERVICES_IMAGE_MIME_TYPES.includes(file.type as (typeof SERVICES_IMAGE_MIME_TYPES)[number])) {
      return NextResponse.json(
        {
          success: false,
          error: `Invalid file type (${file.type}). Allowed types: PNG, JPEG, WebP. Raw SVG is rejected for security.`,
        },
        { status: 400 }
      );
    }

    if (file.size > SERVICES_IMAGE_MAX_BYTES) {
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
            folder: "gohyred-services-projects",
            resource_type: "image",
            // Screenshots keep 16:10-ish readability; limit dimensions, keep quality.
            transformation: [{ width: 1600, height: 1600, crop: "limit", quality: "auto:good" }],
          },
          (error, result) => {
            if (error) {
              console.error("[Services Project Image Upload] Cloudinary error:", error);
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
    console.error("[Services Project Image Upload] Error:", error?.message || error);
    return safeErrorResponse(error, "Failed to upload project image");
  }
}
