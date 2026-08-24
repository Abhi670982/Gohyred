import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * GET /api/map/startups/[id]/saved-status
 *
 * Returns whether the authenticated user has saved this startup.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const { id: startupId } = await params;

    if (!startupId) {
      return NextResponse.json(
        { success: false, error: "Startup ID is required" },
        { status: 400 }
      );
    }

    const saved = await prisma.savedStartup.findUnique({
      where: { userId_startupId: { userId: user.id, startupId } },
    });

    return NextResponse.json({
      success: true,
      isSaved: !!saved,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to check saved status");
  }
}
