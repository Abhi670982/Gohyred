import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { revalidateServicesCache } from "@/lib/services";
import {
  SERVICES_QUOTE_MAX,
  SERVICES_NAME_MAX,
  SERVICES_ROLE_MAX,
  SERVICES_COMPANY_MAX,
  validateServicesTextField,
  validateServicesUrl,
  validateServicesSortOrder,
} from "@/lib/services-validation";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

// Shared handler for PATCH and PUT (partial update of a testimonial)
async function updateTestimonial(req: NextRequest, ctx: RouteContext) {
  try {
    const { errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const { id } = await ctx.params;
    if (!id || typeof id !== "string" || id.length > 64) {
      return NextResponse.json({ success: false, error: "Invalid testimonial id" }, { status: 400 });
    }

    const existing = await prisma.servicesTestimonial.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Testimonial not found" }, { status: 404 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
    }

    const data: Record<string, unknown> = {};

    if (body.quote !== undefined) {
      const v = validateServicesTextField(body.quote, "Quote", SERVICES_QUOTE_MAX, true);
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.quote = v.value;
    }
    if (body.clientName !== undefined) {
      const v = validateServicesTextField(body.clientName, "Client name", SERVICES_NAME_MAX, true);
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.clientName = v.value;
    }
    if (body.clientRole !== undefined) {
      const v = validateServicesTextField(body.clientRole, "Client role", SERVICES_ROLE_MAX, false);
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.clientRole = v.value;
    }
    if (body.company !== undefined) {
      const v = validateServicesTextField(body.company, "Company", SERVICES_COMPANY_MAX, false);
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.company = v.value;
    }
    if (body.avatarUrl !== undefined) {
      const v = validateServicesUrl(body.avatarUrl);
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.avatarUrl = v.normalized;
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

    await prisma.servicesTestimonial.update({ where: { id }, data });

    await revalidateServicesCache();

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to update Services testimonial");
  }
}

export async function PATCH(req: NextRequest, ctx: RouteContext) {
  return updateTestimonial(req, ctx);
}

// PUT is supported as an alias of PATCH (mirrors the about-team API).
export async function PUT(req: NextRequest, ctx: RouteContext) {
  return updateTestimonial(req, ctx);
}

// DELETE /api/admin/services/testimonials/[id] — remove a testimonial
export async function DELETE(req: NextRequest, ctx: RouteContext) {
  try {
    const { errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const { id } = await ctx.params;
    if (!id || typeof id !== "string" || id.length > 64) {
      return NextResponse.json({ success: false, error: "Invalid testimonial id" }, { status: 400 });
    }

    try {
      await prisma.servicesTestimonial.delete({ where: { id } });
    } catch {
      // P2025 — record already gone; removal is idempotent
      return NextResponse.json({ success: false, error: "Testimonial not found" }, { status: 404 });
    }

    await revalidateServicesCache();

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to delete Services testimonial");
  }
}
