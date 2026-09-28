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

// GET /api/admin/services/testimonials — full admin list (includes unpublished)
export async function GET(req: NextRequest) {
  try {
    const { errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    // Bounded admin list (take 200) — a curated testimonial section never
    // needs more, and the endpoint must never be an unbounded dump.
    const testimonials = await prisma.servicesTestimonial.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      take: 200,
    });

    return NextResponse.json({ success: true, data: testimonials });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load Services testimonials");
  }
}

// POST /api/admin/services/testimonials — create a testimonial
export async function POST(req: NextRequest) {
  try {
    const { errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
    }

    const quote = validateServicesTextField(body.quote, "Quote", SERVICES_QUOTE_MAX, true);
    if (!quote.ok) return NextResponse.json({ success: false, error: quote.error }, { status: 400 });
    const clientName = validateServicesTextField(body.clientName, "Client name", SERVICES_NAME_MAX, true);
    if (!clientName.ok) {
      return NextResponse.json({ success: false, error: clientName.error }, { status: 400 });
    }
    const clientRole = validateServicesTextField(body.clientRole, "Client role", SERVICES_ROLE_MAX, false);
    if (!clientRole.ok) {
      return NextResponse.json({ success: false, error: clientRole.error }, { status: 400 });
    }
    const company = validateServicesTextField(body.company, "Company", SERVICES_COMPANY_MAX, false);
    if (!company.ok) {
      return NextResponse.json({ success: false, error: company.error }, { status: 400 });
    }

    const avatarUrl = validateServicesUrl(body.avatarUrl);
    if (!avatarUrl.ok) {
      return NextResponse.json({ success: false, error: avatarUrl.error }, { status: 400 });
    }

    let sortOrder = 0;
    if (body.sortOrder !== undefined && body.sortOrder !== null) {
      const so = validateServicesSortOrder(body.sortOrder);
      if (!so.ok) return NextResponse.json({ success: false, error: so.error }, { status: 400 });
      sortOrder = so.value;
    } else {
      const last = await prisma.servicesTestimonial.findFirst({
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      });
      sortOrder = Math.min((last?.sortOrder ?? -1) + 1, 1_000_000);
    }

    const testimonial = await prisma.servicesTestimonial.create({
      data: {
        quote: quote.value,
        clientName: clientName.value,
        clientRole: clientRole.value,
        company: company.value,
        avatarUrl: avatarUrl.normalized,
        sortOrder,
        isPublished: body.isPublished === undefined ? true : Boolean(body.isPublished),
      },
      select: { id: true },
    });

    await revalidateServicesCache();

    return NextResponse.json({ success: true, data: testimonial }, { status: 201 });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to create Services testimonial");
  }
}
