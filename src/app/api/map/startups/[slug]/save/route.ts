import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * POST /api/map/startups/[slug]/save
 *
 * Save a startup/company for the authenticated user.
 * Uses @@unique([userId, startupId]) to prevent duplicates.
 */
export async function POST(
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

    // Check if already saved
    const existing = await prisma.savedStartup.findUnique({
      where: { userId_startupId: { userId: user.id, startupId: startup.id } },
    });

    if (existing) {
      return NextResponse.json(
        { success: false, error: "Startup already saved" },
        { status: 409 }
      );
    }

    const saved = await prisma.savedStartup.create({
      data: { userId: user.id, startupId: startup.id },
    });

    return NextResponse.json({
      success: true,
      data: {
        id: saved.id,
        startupId: saved.startupId,
        savedAt: saved.savedAt.toISOString(),
      },
      message: "Startup saved successfully",
    }, { status: 201 });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to save startup");
  }
}

/**
 * DELETE /api/map/startups/[slug]/save
 *
 * Unsave a startup/company for the authenticated user.
 */
export async function DELETE(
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

    if (!saved) {
      return NextResponse.json(
        { success: false, error: "Startup not saved" },
        { status: 404 }
      );
    }

    await prisma.savedStartup.delete({ where: { id: saved.id } });

    return NextResponse.json({
      success: true,
      message: "Startup unsaved successfully",
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to unsave startup");
  }
}
