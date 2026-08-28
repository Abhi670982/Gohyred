import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// Cache revalidation: announcement changes rarely, so cache for 5 minutes.
// When admin updates, we call revalidateTag('announcement') to bust the cache.
export const revalidate = 300;

export async function GET() {
  try {
    const settings = await prisma.settings.findUnique({
      where: { settingsId: "global" },
      select: { homepageAnnouncement: true },
    });

    if (!settings?.homepageAnnouncement) {
      return NextResponse.json(
        { success: true, data: null },
        {
          headers: {
            "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
          },
        }
      );
    }

    // Try to parse as JSON (new rich format)
    try {
      const parsed = JSON.parse(settings.homepageAnnouncement);

      // Validate required fields
      if (typeof parsed !== "object" || !parsed.message) {
        return NextResponse.json(
          { success: true, data: null },
          {
            headers: {
              "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
            },
          }
        );
      }

      const now = new Date();

      // Check isActive flag
      if (!parsed.isActive) {
        return NextResponse.json(
          { success: true, data: null },
          {
            headers: {
              "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
            },
          }
        );
      }

      // Check date range if provided
      if (parsed.startDate && new Date(parsed.startDate) > now) {
        return NextResponse.json(
          { success: true, data: null },
          {
            headers: {
              "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
            },
          }
        );
      }
      if (parsed.endDate && new Date(parsed.endDate) < now) {
        return NextResponse.json(
          { success: true, data: null },
          {
            headers: {
              "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
            },
          }
        );
      }

      return NextResponse.json(
        {
          success: true,
          data: {
            message: parsed.message as string,
            link: (parsed.link as string) || null,
            isActive: true,
          },
        },
        {
          headers: {
            "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
          },
        }
      );
    } catch {
      // Legacy plain-string fallback: treat non-empty string as active announcement
      const msg = settings.homepageAnnouncement.trim();
      if (!msg) {
        return NextResponse.json(
          { success: true, data: null },
          {
            headers: {
              "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
            },
          }
        );
      }

      return NextResponse.json(
        {
          success: true,
          data: { message: msg, link: null, isActive: true },
        },
        {
          headers: {
            "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
          },
        }
      );
    }
  } catch {
    return NextResponse.json(
      { success: true, data: null },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
        },
      }
    );
  }
}
