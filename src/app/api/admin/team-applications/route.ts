import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { validatePagination } from "@/lib/api-validators";
import { isTeamApplicationStatus } from "@/lib/team-application-validation";

export const dynamic = "force-dynamic";

// GET /api/admin/team-applications
// Admin-only. Lists applications with optional status filter, text search and
// keyset-safe pagination. Never returns resumeUrls to the list client — the
// authenticated resume route is used instead.
export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = req.nextUrl;
    const statusRaw = searchParams.get("status") || "";
    const q = (searchParams.get("q") || "").slice(0, 100).trim();
    const { page, limit, skip } = validatePagination(searchParams, 20, 100);

    const where: any = {};
    if (statusRaw && isTeamApplicationStatus(statusRaw)) {
      where.status = statusRaw;
    }
    if (q) {
      where.OR = [
        { fullName: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { role: { contains: q, mode: "insensitive" } },
        { college: { contains: q, mode: "insensitive" } },
      ];
    }

    const [applications, total] = await Promise.all([
      prisma.teamApplication.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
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
          experience: true,
          resumeFileName: true,
          status: true,
          adminNotes: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.teamApplication.count({ where }),
    ]);

    return NextResponse.json({
      success: true,
      data: { applications, total, page, limit },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load team applications");
  }
}