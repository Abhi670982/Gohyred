import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { safeErrorResponse } from "@/lib/security";
import { logAdminAction } from "@/lib/audit-logger";
import { invalidateStartupRadarCache } from "@/lib/startup-radar/cache";
import { invalidateAdCache } from "@/lib/ad-cache";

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

// PATCH - Approve or Reject a startup submission or promotion request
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

    // ── 1. Check if it's a Directory Submission ──
    const submission = await prisma.startupSubmission.findUnique({
      where: { id }
    });

    if (submission) {
      if (action === 'approve') {
        let promotedStartupId = submission.promotedStartupId;

        // Promote / Upsert into public Startup Radar dataset
        const baseSlug = slugify(submission.startupName) || "startup";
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

        await invalidateStartupRadarCache();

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
          message: `Startup "${submission.startupName}" approved and added to directory!`,
          data: updatedSubmission
        });

      } else {
        // Reject directory submission
        const updatedSubmission = await prisma.startupSubmission.update({
          where: { id },
          data: {
            status: "REJECTED",
            reviewedBy: admin.email,
            reviewedAt: new Date(),
            rejectionReason: (rejectionReason || "").trim() || "Does not meet listing criteria"
          }
        });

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
          message: `Startup "${submission.startupName}" submission rejected.`,
          data: updatedSubmission
        });
      }
    }

    // ── 2. Check if it's a Promotion Request ──
    const promo = await prisma.advertisingRequest.findUnique({
      where: { id }
    });

    if (promo) {
      if (action === 'approve') {
        const updatedPromo = await prisma.advertisingRequest.update({
          where: { id },
          data: {
            status: "APPROVED",
            approvedAt: new Date(),
            adminNotes: null
          }
        });

        // Invalidate ad cache so banner shows immediately
        invalidateAdCache();
        await invalidateStartupRadarCache();

        await logAdminAction({
          req,
          admin: {
            _id: admin.id,
            fullName: admin.fullName,
            email: admin.email
          },
          action: "Approved Startup Promotion",
          resource: "AdvertisingRequest",
          resourceId: id,
          details: `Approved promotion for "${promo.companyName}" (${promo.destinationUrl}). Banner is now live.`
        });

        return NextResponse.json({
          success: true,
          message: `Promotion for "${promo.companyName}" approved! Banner is now live on Gohyred.`,
          data: updatedPromo
        });
      } else {
        const updatedPromo = await prisma.advertisingRequest.update({
          where: { id },
          data: {
            status: "REJECTED",
            rejectedAt: new Date(),
            adminNotes: (rejectionReason || "").trim() || "Does not meet advertising criteria"
          }
        });

        invalidateAdCache();

        await logAdminAction({
          req,
          admin: {
            _id: admin.id,
            fullName: admin.fullName,
            email: admin.email
          },
          action: "Rejected Startup Promotion",
          resource: "AdvertisingRequest",
          resourceId: id,
          details: `Rejected promotion for "${promo.companyName}". Reason: ${updatedPromo.adminNotes}`
        });

        return NextResponse.json({
          success: true,
          message: `Promotion request for "${promo.companyName}" rejected.`,
          data: updatedPromo
        });
      }
    }

    return NextResponse.json({ success: false, error: "Submission not found" }, { status: 404 });

  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to update submission status");
  }
}

// DELETE - Remove a submission
export async function DELETE(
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
      return NextResponse.json({ success: false, error: "Missing ID" }, { status: 400 });
    }

    const sub = await prisma.startupSubmission.findUnique({ where: { id } });
    if (sub) {
      await prisma.startupSubmission.delete({ where: { id } });
      await invalidateStartupRadarCache();
      return NextResponse.json({ success: true, message: "Directory submission deleted successfully" });
    }

    const promo = await prisma.advertisingRequest.findUnique({ where: { id } });
    if (promo) {
      await prisma.advertisingRequest.delete({ where: { id } });
      invalidateAdCache();
      return NextResponse.json({ success: true, message: "Promotion request deleted successfully" });
    }

    return NextResponse.json({ success: false, error: "Submission not found" }, { status: 404 });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to delete submission");
  }
}
