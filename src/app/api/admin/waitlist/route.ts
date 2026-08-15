import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { safeErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const query = searchParams.get("q")?.trim() || "";
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "10", 10)));

    const where: Prisma.ProWaitlistWhereInput = {};

    if (query) {
      where.user = {
        OR: [
          { fullName: { contains: query, mode: "insensitive" } },
          { email: { contains: query, mode: "insensitive" } },
        ]
      };
    }

    const [entries, totalFilteredCount, totalUniqueCount] = await Promise.all([
      prisma.proWaitlist.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { joinedAt: "desc" },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              profileImage: true,
            }
          }
        }
      }),
      prisma.proWaitlist.count({ where }),
      prisma.proWaitlist.count(),
    ]);

    const pages = Math.ceil(totalFilteredCount / limit) || 1;

    return NextResponse.json({
      success: true,
      data: {
        entries: entries.map((entry) => ({
          id: entry.id,
          userId: entry.userId,
          planName: entry.planName || "Pro",
          joinedAt: entry.joinedAt.toISOString(),
          user: {
            id: entry.user.id,
            fullName: entry.user.fullName,
            email: entry.user.email,
            profileImage: entry.user.profileImage,
          }
        })),
        totalUniqueCount,
        totalFilteredCount,
        page,
        pages,
        limit,
      }
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to fetch waitlist users.");
  }
}
