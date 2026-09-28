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

// GET /api/admin/services/projects — full admin list (includes unpublished)
export async function GET(req: NextRequest) {
  try {
    const { errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    // Admin list is bounded (take 200) — plenty for a curated portfolio,
    // and it keeps the endpoint from ever becoming an unbounded dump.
    const projects = await prisma.servicesProject.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      take: 200,
    });

    return NextResponse.json({ success: true, data: projects });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load Services projects");
  }
}

// POST /api/admin/services/projects — create a project
export async function POST(req: NextRequest) {
  try {
    const { errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
    }

    const title = validateServicesTextField(body.title, "Title", SERVICES_TITLE_MAX, true);
    if (!title.ok) return NextResponse.json({ success: false, error: title.error }, { status: 400 });
    const description = validateServicesTextField(
      body.description,
      "Description",
      SERVICES_DESCRIPTION_MAX,
      false
    );
    if (!description.ok) {
      return NextResponse.json({ success: false, error: description.error }, { status: 400 });
    }

    const imageUrl = validateServicesUrl(body.imageUrl);
    if (!imageUrl.ok) return NextResponse.json({ success: false, error: imageUrl.error }, { status: 400 });
    const projectUrl = validateServicesUrl(body.projectUrl);
    if (!projectUrl.ok) {
      return NextResponse.json({ success: false, error: projectUrl.error }, { status: 400 });
    }

    const technologies = validateServicesTechnologies(body.technologies);
    if (!technologies.ok) {
      return NextResponse.json({ success: false, error: technologies.error }, { status: 400 });
    }

    let sortOrder = 0;
    if (body.sortOrder !== undefined && body.sortOrder !== null) {
      const so = validateServicesSortOrder(body.sortOrder);
      if (!so.ok) return NextResponse.json({ success: false, error: so.error }, { status: 400 });
      sortOrder = so.value;
    } else {
      // Append after the current last project
      const last = await prisma.servicesProject.findFirst({
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      });
      sortOrder = Math.min((last?.sortOrder ?? -1) + 1, 1_000_000);
    }

    const project = await prisma.servicesProject.create({
      data: {
        title: title.value,
        description: description.value,
        imageUrl: imageUrl.normalized,
        projectUrl: projectUrl.normalized,
        technologies: technologies.value,
        sortOrder,
        isPublished: body.isPublished === undefined ? true : Boolean(body.isPublished),
      },
      select: { id: true },
    });

    await revalidateServicesCache();

    return NextResponse.json({ success: true, data: project }, { status: 201 });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to create Services project");
  }
}
