import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { admin: admin, errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const resolvedParams = await params;
    const jobId = resolvedParams.id;

    // Fetch job details from Postgres. Only the audit line below reads fields,
    // so this is an explicit projection rather than a full-row read.
    const job = await prisma.job.findUnique({
      where: { id: jobId },
      select: { title: true, company: true }
    });

    if (!job) {
      return NextResponse.json({ success: false, error: "Job not found" }, { status: 404 });
    }

    // Delete in PostgreSQL
    await prisma.job.delete({
      where: { id: jobId }
    });

    // Log admin action using structured audit logger
    const { logAdminAction } = await import("@/lib/audit-logger");
    await logAdminAction({
      req,
      admin: {
        _id: admin.id,
        fullName: admin.fullName,
        email: admin.email
      },
      action: "Deleted Manual Job",
      resource: "Job",
      resourceId: jobId,
      details: `Deleted job posting: '${job.title}' by ${job.company}`,
    });

    return NextResponse.json({
      success: true,
      message: "Job posting deleted successfully",
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to delete job posting");
  }
}
