import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { safeErrorResponse } from "@/lib/security";
import { logAdminAction } from "@/lib/audit-logger";
import { invalidateStartupRadarCache } from "@/lib/startup-radar/cache";

export const dynamic = "force-dynamic";

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function extractDomain(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

// PATCH - Approve or Reject a startup submission
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ success: false, error: "Missing submission ID" }, { status: 400 });
    }

    const body = await req.json();
    const { action, rejectionReason } = body;

    if (!action || !['approve', 'reject'].includes(action)) {
      return NextResponse.json(
        { success: false, error: "Invalid action. Must be 'approve' or 'reject'." },
        { status: 400 }
      );
    }

    const submission = await prisma.startupSubmission.findUnique({
      where: { id }
    });

    if (!submission) {
      return NextResponse.json({ success: false, error: "Submission not found" }, { status: 404 });
    }

    if (action === 'approve') {
      let promotedStartupId = submission.promotedStartupId;

      // 1. Promote / Upsert into public Startup Radar dataset
      let baseSlug = slugify(submission.startupName) || "startup";
      let finalSlug = baseSlug;

      // Ensure unique slug
      const existingSlug = await prisma.startup.findUnique({ where: { slug: finalSlug } });
      if (existingSlug && existingSlug.id !== promotedStartupId) {
        finalSlug = `${baseSlug}-${Math.floor(1000 + Math.random() * 9000)}`;
      }

      const domain = extractDomain(submission.website);

      let promotedStartup;
      if (promotedStartupId) {
        promotedStartup = await prisma.startup.update({
          where: { id: promotedStartupId },
          data: {
            name: submission.startupName,
            website: submission.website,
            description: submission.shortDescription,
            sector: submission.category,
            location: submission.location || undefined,
            logoUrl: submission.logoUrl || undefined,
            domain: domain || undefined,
            verified: true,
            dataSource: "self_serve"
          }
        });
      } else {
        promotedStartup = await prisma.startup.create({
          data: {
            name: submission.startupName,
            slug: finalSlug,
            website: submission.website,
            domain: domain || undefined,
            description: submission.shortDescription,
            sector: submission.category,
            location: submission.location || undefined,
            city: "Delhi NCR",
            logoUrl: submission.logoUrl || undefined,
            verified: true,
            dataSource: "self_serve"
          }
        });
        promotedStartupId = promotedStartup.id;
      }

      // 2. Update Submission status
      const updatedSubmission = await prisma.startupSubmission.update({
        where: { id },
        data: {
          status: "APPROVED",
          reviewedBy: admin.email,
          reviewedAt: new Date(),
          rejectionReason: null,
          promotedStartupId
        }
      });

      // 3. Invalidate Startup Radar Cache so approved startup appears immediately
      await invalidateStartupRadarCache();

      // 4. Audit Logging
      await logAdminAction({
        req,
        admin: {
          _id: admin.id,
          fullName: admin.fullName,
          email: admin.email
        },
        action: "Approved Startup Submission",
        resource: "StartupSubmission",
        resourceId: id,
        details: `Approved startup "${submission.startupName}" (${submission.website}) and promoted to public Startup Radar (ID: ${promotedStartupId})`
      });

      return NextResponse.json({
        success: true,
        message: "Startup submission approved and promoted to Startup Radar directory.",
        data: updatedSubmission
      });

    } else {
      // Reject submission
      const updatedSubmission = await prisma.startupSubmission.update({
        where: { id },
        data: {
          status: "REJECTED",
          reviewedBy: admin.email,
          reviewedAt: new Date(),
          rejectionReason: (rejectionReason || "").trim() || "Does not meet listing criteria"
        }
      });

      // Audit Logging
      await logAdminAction({
        req,
        admin: {
          _id: admin.id,
          fullName: admin.fullName,
          email: admin.email
        },
        action: "Rejected Startup Submission",
        resource: "StartupSubmission",
        resourceId: id,
        details: `Rejected startup "${submission.startupName}" (${submission.website}). Reason: ${updatedSubmission.rejectionReason}`
      });

      return NextResponse.json({
        success: true,
        message: "Startup submission rejected.",
        data: updatedSubmission
      });
    }

  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to update startup submission status");
  }
}
