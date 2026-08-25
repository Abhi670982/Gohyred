import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { Prisma, StartupSubmissionStatus } from "@prisma/client";
import { safeErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

// GET - List startup submissions with search, status filter, and pagination
export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "10", 10)));
    const search = (searchParams.get("q") || "").trim();
    const statusParam = (searchParams.get("status") || "").trim().toUpperCase();

    const skip = (page - 1) * limit;
    const andConditions: Prisma.StartupSubmissionWhereInput[] = [];

    if (statusParam && ['PENDING', 'APPROVED', 'REJECTED'].includes(statusParam)) {
      andConditions.push({ status: statusParam as StartupSubmissionStatus });
    }

    if (search) {
      andConditions.push({
        OR: [
          { startupName: { contains: search, mode: "insensitive" } },
          { website: { contains: search, mode: "insensitive" } },
          { submitterEmail: { contains: search, mode: "insensitive" } },
          { category: { contains: search, mode: "insensitive" } },
          { location: { contains: search, mode: "insensitive" } },
        ]
      });
    }

    const where: Prisma.StartupSubmissionWhereInput = andConditions.length > 0 ? { AND: andConditions } : {};

    const [submissions, total, counts] = await Promise.all([
      prisma.startupSubmission.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: {
          user: {
            select: { id: true, fullName: true, email: true }
          }
        }
      }),
      prisma.startupSubmission.count({ where }),
      prisma.startupSubmission.groupBy({
        by: ['status'],
        _count: { status: true }
      })
    ]);

    const statusCounts = {
      ALL: 0,
      PENDING: 0,
      APPROVED: 0,
      REJECTED: 0
    };

    counts.forEach(c => {
      if (c.status in statusCounts) {
        statusCounts[c.status] = c._count.status;
      }
      statusCounts.ALL += c._count.status;
    });

    const pages = Math.ceil(total / limit) || 1;

    return NextResponse.json({
      success: true,
      data: {
        submissions,
        total,
        page,
        pages,
        counts: statusCounts
      }
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to retrieve startup submissions");
  }
}
