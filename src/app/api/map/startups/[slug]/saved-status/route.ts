import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * GET /api/map/startups/[slug]/saved-status
 *
 * Returns whether the authenticated user has saved this startup.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const { slug } = await params;

    if (!slug) {
      return NextResponse.json(
        { success: false, error: "Startup slug is required" },
        { status: 400 }
      );
    }

    // Resolve slug → startup
    const startup = await prisma.startup.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!startup) {
      return NextResponse.json(
        { success: false, error: "Startup not found" },
        { status: 404 }
      );
    }

    const saved = await prisma.savedStartup.findUnique({
      where: { userId_startupId: { userId: user.id, startupId: startup.id } },
    });

    return NextResponse.json({
      success: true,
      isSaved: !!saved,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to check saved status");
  }
}
