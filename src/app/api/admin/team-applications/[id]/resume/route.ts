import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { isValidApplicationId, streamResumeResponse } from "@/lib/team-application-resume";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    if (!isValidApplicationId(id)) {
      return NextResponse.json({ success: false, error: "Application not found" }, { status: 404 });
    }

    const application = await prisma.teamApplication.findUnique({
      where: { id },
      select: { fullName: true, resumeUrl: true, resumeFileName: true },
    });
    if (!application) {
      return NextResponse.json({ success: false, error: "Application not found" }, { status: 404 });
    }
    if (!application.resumeUrl) {
      return NextResponse.json({ success: false, error: "No resume on this application" }, { status: 404 });
    }

    const mode = req.nextUrl.searchParams.get("mode") === "download" ? "download" : "view";
    return await streamResumeResponse({
      resumeUrl: application.resumeUrl,
      mode,
      fullName: application.fullName,
      originalFileName: application.resumeFileName,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load resume");
  }
}