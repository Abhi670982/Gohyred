import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  try {
    const settings = await prisma.settings.findUnique({
      where: { settingsId: "global" },
      select: { homepageAnnouncement: true },
    });

    if (!settings?.homepageAnnouncement) {
      return NextResponse.json({ success: true, data: null });
    }

    // Try to parse as JSON (new rich format)
    try {
      const parsed = JSON.parse(settings.homepageAnnouncement);

      // Validate required fields
      if (typeof parsed !== "object" || !parsed.message) {
        return NextResponse.json({ success: true, data: null });
      }

      const now = new Date();

      // Check isActive flag
      if (!parsed.isActive) {
        return NextResponse.json({ success: true, data: null });
      }

      // Check date range if provided
      if (parsed.startDate && new Date(parsed.startDate) > now) {
        return NextResponse.json({ success: true, data: null });
      }
      if (parsed.endDate && new Date(parsed.endDate) < now) {
        return NextResponse.json({ success: true, data: null });
      }

      return NextResponse.json({
        success: true,
        data: {
          message: parsed.message as string,
          link: (parsed.link as string) || null,
          isActive: true,
        },
      });
    } catch {
      // Legacy plain-string fallback: treat non-empty string as active announcement
      const msg = settings.homepageAnnouncement.trim();
      if (!msg) return NextResponse.json({ success: true, data: null });

      return NextResponse.json({
        success: true,
        data: { message: msg, link: null, isActive: true },
      });
    }
  } catch {
    return NextResponse.json({ success: true, data: null });
  }
}
