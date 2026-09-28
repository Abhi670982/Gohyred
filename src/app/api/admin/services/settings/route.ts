import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { revalidateServicesCache } from "@/lib/services";
import { validateServicesStatNumber } from "@/lib/services-validation";

export const dynamic = "force-dynamic";

// GET /api/admin/services/settings — current Services statistics
export async function GET(req: NextRequest) {
  try {
    const { errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const settings = await prisma.servicesSettings.findUnique({
      where: { servicesId: "global" },
      select: {
        projectsDelivered: true,
        clientFeedback: true,
        updatedAt: true,
      },
    });

    return NextResponse.json({
      success: true,
      data: settings ?? { projectsDelivered: 0, clientFeedback: 0, updatedAt: null },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load Services settings");
  }
}

// PATCH /api/admin/services/settings — update admin-controlled statistics.
// Team Members is intentionally NOT settable here: it is derived from the
// existing AboutTeamMember table (single source of truth).
export async function PATCH(req: NextRequest) {
  try {
    const { errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
    }

    const data: Record<string, unknown> = {};

    if (body.projectsDelivered !== undefined) {
      const v = validateServicesStatNumber(body.projectsDelivered, "Projects Delivered");
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.projectsDelivered = v.value;
    }
    if (body.clientFeedback !== undefined) {
      const v = validateServicesStatNumber(body.clientFeedback, "Client Feedback");
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.clientFeedback = v.value;
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json(
        { success: false, error: "No updatable fields provided" },
        { status: 400 }
      );
    }

    const settings = await prisma.servicesSettings.upsert({
      where: { servicesId: "global" },
      update: data,
      create: {
        servicesId: "global",
        projectsDelivered: (data.projectsDelivered as number) ?? 0,
        clientFeedback: (data.clientFeedback as number) ?? 0,
      },
      select: { projectsDelivered: true, clientFeedback: true, updatedAt: true },
    });

    // Targeted invalidation — only Services page data.
    await revalidateServicesCache();

    return NextResponse.json({ success: true, data: settings });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to update Services settings");
  }
}
