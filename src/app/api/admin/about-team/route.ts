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

// GET /api/admin/about-team — list all team members (admin view, includes inactive)
export async function GET() {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const members = await prisma.aboutTeamMember.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        name: true,
        role: true,
        description: true,
        photoUrl: true,
        linkedinUrl: true,
        twitterUrl: true,
        githubUrl: true,
        email: true,
        otherUrl: true,
        isActive: true,
        sortOrder: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return NextResponse.json({ success: true, data: members });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load team members");
  }
}

// POST /api/admin/about-team — create a team member
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
    }

    const name = validateTeamTextField(body.name, "Name", TEAM_NAME_MAX, true);
    if (!name.ok) return NextResponse.json({ success: false, error: name.error }, { status: 400 });
    const role = validateTeamTextField(body.role, "Role", TEAM_ROLE_MAX, true);
    if (!role.ok) return NextResponse.json({ success: false, error: role.error }, { status: 400 });
    const description = validateTeamTextField(body.description, "Description", TEAM_DESCRIPTION_MAX, false);
    if (!description.ok) {
      return NextResponse.json({ success: false, error: description.error }, { status: 400 });
    }
    const badge = validateTeamBadge(body.badge);
    if (!badge.ok) {
      return NextResponse.json({ success: false, error: badge.error }, { status: 400 });
    }

    const linkedin = validateTeamUrl(body.linkedinUrl, "http");
    if (!linkedin.ok) return NextResponse.json({ success: false, error: linkedin.error }, { status: 400 });
    const twitter = validateTeamUrl(body.twitterUrl, "http");
    if (!twitter.ok) return NextResponse.json({ success: false, error: twitter.error }, { status: 400 });
    const github = validateTeamUrl(body.githubUrl, "http");
    if (!github.ok) return NextResponse.json({ success: false, error: github.error }, { status: 400 });
    const other = validateTeamUrl(body.otherUrl, "http");
    if (!other.ok) return NextResponse.json({ success: false, error: other.error }, { status: 400 });
    const email = validateTeamUrl(body.email, "mailto");
    if (!email.ok) return NextResponse.json({ success: false, error: email.error }, { status: 400 });

    if (body.photoUrl !== undefined && body.photoUrl !== null && typeof body.photoUrl !== "string") {
      return NextResponse.json({ success: false, error: "photoUrl must be a string" }, { status: 400 });
    }

    // sortOrder: optional explicit value, else append after the current last member
    let sortOrder = 0;
    if (typeof body.sortOrder === "number" && Number.isFinite(body.sortOrder)) {
      sortOrder = Math.trunc(body.sortOrder);
    } else {
      const last = await prisma.aboutTeamMember.findFirst({
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      });
      sortOrder = (last?.sortOrder ?? -1) + 1;
    }

    const member = await prisma.aboutTeamMember.create({
      data: {
        name: name.value,
        role: role.value,
        description: description.value,
        badge: badge.value,
        photoUrl: (body.photoUrl as string | undefined)?.trim() || null,
        linkedinUrl: linkedin.normalized,
        twitterUrl: twitter.normalized,
        githubUrl: github.normalized,
        email: email.normalized,
        otherUrl: other.normalized,
        isActive: body.isActive === undefined ? true : Boolean(body.isActive),
        sortOrder,
      },
      select: { id: true },
    });

    await revalidateTeamCache();

    return NextResponse.json({ success: true, data: member }, { status: 201 });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to create team member");
  }
}
