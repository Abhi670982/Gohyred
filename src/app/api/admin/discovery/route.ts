import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { safeErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/discovery
 *
 * Lists recent startup discovery batches and candidate metrics.
 */
export async function GET(req: NextRequest) {
  try {
    const { admin, errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "10", 10)));
    const batchId = searchParams.get("batchId");

    if (batchId) {
      const candidates = await prisma.startupDiscoveryCandidate.findMany({
        where: { batchId },
        orderBy: { createdAt: "desc" },
        take: 100,
      });

      return NextResponse.json({
        success: true,
        data: { candidates },
      });
    }

    const batches = await prisma.startupDiscoveryBatch.findMany({
      orderBy: { startedAt: "desc" },
      take: limit,
      include: {
        _count: {
          select: { candidates: true },
        },
      },
    });

    return NextResponse.json({
      success: true,
      data: { batches },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to fetch discovery batches");
  }
}
