import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { revalidateServicesCache } from "@/lib/services";
import {
  SERVICES_TITLE_MAX,
  SERVICES_DESCRIPTION_MAX,
  validateServicesTextField,
  validateServicesUrl,
  validateServicesTechnologies,
  validateServicesSortOrder,
} from "@/lib/services-validation";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

// Shared handler for PATCH and PUT (partial update of a project)
async function updateProject(req: NextRequest, ctx: RouteContext) {
  try {
    const { errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const { id } = await ctx.params;
    if (!id || typeof id !== "string" || id.length > 64) {
      return NextResponse.json({ success: false, error: "Invalid project id" }, { status: 400 });
    }

    const existing = await prisma.servicesProject.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Project not found" }, { status: 404 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
    }

    const data: Record<string, unknown> = {};

    if (body.title !== undefined) {
      const v = validateServicesTextField(body.title, "Title", SERVICES_TITLE_MAX, true);
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.title = v.value;
    }
    if (body.description !== undefined) {
      const v = validateServicesTextField(body.description, "Description", SERVICES_DESCRIPTION_MAX, false);
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.description = v.value;
    }
    if (body.imageUrl !== undefined) {
      const v = validateServicesUrl(body.imageUrl);
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.imageUrl = v.normalized;
    }
    if (body.projectUrl !== undefined) {
      const v = validateServicesUrl(body.projectUrl);
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.projectUrl = v.normalized;
    }
    if (body.technologies !== undefined) {
      const v = validateServicesTechnologies(body.technologies);
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.technologies = v.value;
    }
    if (body.sortOrder !== undefined) {
      const v = validateServicesSortOrder(body.sortOrder);
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.sortOrder = v.value;
    }
    if (body.isPublished !== undefined) {
      data.isPublished = Boolean(body.isPublished);
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json(
        { success: false, error: "No updatable fields provided" },
        { status: 400 }
      );
    }

    await prisma.servicesProject.update({ where: { id }, data });

    await revalidateServicesCache();

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to update Services project");
  }
}

export async function PATCH(req: NextRequest, ctx: RouteContext) {
  return updateProject(req, ctx);
}

// PUT is supported as an alias of PATCH (mirrors the about-team API).
export async function PUT(req: NextRequest, ctx: RouteContext) {
  return updateProject(req, ctx);
}

// DELETE /api/admin/services/projects/[id] — remove a project
export async function DELETE(req: NextRequest, ctx: RouteContext) {
  try {
    const { errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const { id } = await ctx.params;
    if (!id || typeof id !== "string" || id.length > 64) {
      return NextResponse.json({ success: false, error: "Invalid project id" }, { status: 400 });
    }

    try {
      await prisma.servicesProject.delete({ where: { id } });
    } catch {
      // P2025 — record already gone; removal is idempotent
      return NextResponse.json({ success: false, error: "Project not found" }, { status: 404 });
    }

    await revalidateServicesCache();

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to delete Services project");
  }
}
