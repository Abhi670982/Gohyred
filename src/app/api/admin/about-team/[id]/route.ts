import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { revalidateTeamCache } from "@/lib/about-team";
import {
  TEAM_NAME_MAX,
  TEAM_ROLE_MAX,
  TEAM_DESCRIPTION_MAX,
  validateTeamTextField,
  validateTeamUrl,
  validateTeamBadge,
} from "@/lib/about-team-validation";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

// Shared handler for PATCH and PUT (partial update of a team member)
async function updateMember(req: NextRequest, ctx: RouteContext) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await ctx.params;
    if (!id || typeof id !== "string" || id.length > 64) {
      return NextResponse.json({ success: false, error: "Invalid member id" }, { status: 400 });
    }

    const existing = await prisma.aboutTeamMember.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Team member not found" }, { status: 404 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
    }

    const data: Record<string, unknown> = {};

    if (body.name !== undefined) {
      const name = validateTeamTextField(body.name, "Name", TEAM_NAME_MAX, true);
      if (!name.ok) return NextResponse.json({ success: false, error: name.error }, { status: 400 });
      data.name = name.value;
    }
    if (body.role !== undefined) {
      const role = validateTeamTextField(body.role, "Role", TEAM_ROLE_MAX, true);
      if (!role.ok) return NextResponse.json({ success: false, error: role.error }, { status: 400 });
      data.role = role.value;
    }
    if (body.description !== undefined) {
      const description = validateTeamTextField(body.description, "Description", TEAM_DESCRIPTION_MAX, false);
      if (!description.ok) {
        return NextResponse.json({ success: false, error: description.error }, { status: 400 });
      }
      data.description = description.value;
    }
    if (body.badge !== undefined) {
      const badge = validateTeamBadge(body.badge);
      if (!badge.ok) {
        return NextResponse.json({ success: false, error: badge.error }, { status: 400 });
      }
      data.badge = badge.value;
    }

    if (body.photoUrl !== undefined) {
      if (body.photoUrl !== null && typeof body.photoUrl !== "string") {
        return NextResponse.json({ success: false, error: "photoUrl must be a string" }, { status: 400 });
      }
      data.photoUrl = (body.photoUrl as string | null)?.trim() || null;
    }

    if (body.linkedinUrl !== undefined) {
      const v = validateTeamUrl(body.linkedinUrl, "http");
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.linkedinUrl = v.normalized;
    }
    if (body.twitterUrl !== undefined) {
      const v = validateTeamUrl(body.twitterUrl, "http");
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.twitterUrl = v.normalized;
    }
    if (body.githubUrl !== undefined) {
      const v = validateTeamUrl(body.githubUrl, "http");
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.githubUrl = v.normalized;
    }
    if (body.otherUrl !== undefined) {
      const v = validateTeamUrl(body.otherUrl, "http");
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.otherUrl = v.normalized;
    }
    if (body.email !== undefined) {
      const v = validateTeamUrl(body.email, "mailto");
      if (!v.ok) return NextResponse.json({ success: false, error: v.error }, { status: 400 });
      data.email = v.normalized;
    }

    if (body.isActive !== undefined) {
      data.isActive = Boolean(body.isActive);
    }
    if (body.sortOrder !== undefined) {
      if (typeof body.sortOrder !== "number" || !Number.isFinite(body.sortOrder)) {
        return NextResponse.json({ success: false, error: "sortOrder must be a number" }, { status: 400 });
      }
      data.sortOrder = Math.trunc(body.sortOrder);
    }

    await prisma.aboutTeamMember.update({ where: { id }, data });

    await revalidateTeamCache();

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to update team member");
  }
}

export async function PATCH(req: NextRequest, ctx: RouteContext) {
  return updateMember(req, ctx);
}

// PUT is supported as an alias of PATCH for REST-conventional full updates.
export async function PUT(req: NextRequest, ctx: RouteContext) {
  return updateMember(req, ctx);
}

// DELETE /api/admin/about-team/[id] — remove a team member
export async function DELETE(_req: NextRequest, ctx: RouteContext) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await ctx.params;
    if (!id || typeof id !== "string" || id.length > 64) {
      return NextResponse.json({ success: false, error: "Invalid member id" }, { status: 400 });
    }

    try {
      await prisma.aboutTeamMember.delete({ where: { id } });
    } catch {
      // P2025 — record already gone; removal is idempotent
      return NextResponse.json({ success: false, error: "Team member not found" }, { status: 404 });
    }

    await revalidateTeamCache();

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to remove team member");
  }
}
