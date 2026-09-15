import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// Public config for the Quick Questions feedback card. Changes rarely, so the
// route is cached for 5 minutes (same pattern as /api/announcement). A single
// select query, no writes, no per-user state.
export const revalidate = 300;

export async function GET() {
  try {
    const settings = await prisma.settings.findUnique({
      where: { settingsId: "global" },
      select: { featureFlags: true },
    });

    const flags = (settings?.featureFlags as Record<string, unknown>) || {};

    return NextResponse.json(
      {
        success: true,
        data: {
          enabled: flags.quickQuestionsFeedback === true,
          campaignVersion:
            typeof flags.quickQuestionsFeedbackV === "number"
              ? flags.quickQuestionsFeedbackV
              : 1,
        },
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
        },
      }
    );
  } catch {
    // Fail closed: never show the card if config can't be loaded.
    return NextResponse.json(
      { success: true, data: { enabled: false, campaignVersion: 0 } },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
        },
      }
    );
  }
}
