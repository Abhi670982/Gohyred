import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import {
  sanitizeText,
  validateStatus,
  APP_NOTES_MAX,
  type TeamApplicationStatusValue,
} from "@/lib/team-application-validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

// GET /api/admin/team-applications/[id]
// Admin-only. Full detail for a single application (includes resume reference).
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const application = await prisma.teamApplication.findUnique({
      where: { id },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        college: true,
        course: true,
        graduationYear: true,
        location: true,
        linkedinUrl: true,
        githubUrl: true,
        portfolioUrl: true,
        experience: true,
        introduction: true,
        resumeUrl: true,
        resumeFileName: true,
        status: true,
        adminNotes: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!application) {
      return NextResponse.json({ success: false, error: "Application not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: application });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load application");
  }
}

// PATCH /api/admin/team-applications/[id]
// Admin-only. Updates only allowlisted review fields: status + admin notes.
// The candidate's submitted data is immutable once stored.
export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
    }

    const data: { status?: TeamApplicationStatusValue; adminNotes?: string | null } = {};

    if (body.status !== undefined) {
      const status = validateStatus(body.status);
      if (!status.ok) return NextResponse.json({ success: false, error: status.error }, { status: 400 });
      data.status = status.value;
    }

    if (body.adminNotes !== undefined) {
      if (body.adminNotes === null || body.adminNotes === "") {
        data.adminNotes = null;
      } else {
        const notes = sanitizeText(body.adminNotes, APP_NOTES_MAX);
        if (!notes.ok) return NextResponse.json({ success: false, error: notes.error }, { status: 400 });
        data.adminNotes = notes.value;
      }
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ success: false, error: "Nothing to update" }, { status: 400 });
    }

    const updated = await prisma.teamApplication.update({
      where: { id },
      data,
      select: {
        id: true,
        status: true,
        adminNotes: true,
        updatedAt: true,
      },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to update application");
  }
}