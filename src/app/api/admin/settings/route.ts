import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa, requireAdminWithStepUp } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { safeErrorResponse } from "@/lib/security";
import { revalidateTag } from "next/cache";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { admin: admin, errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    let settings = await prisma.settings.findUnique({
      where: { settingsId: "global" }
    });

    if (!settings) {
      settings = await prisma.settings.create({
        data: {
          settingsId: "global",
          maintenanceMode: false,
          homepageAnnouncement: "",
          geminiKeyPlaceholder: "",
          featureFlags: { resumeParsing: true, scraperEnabled: true, aiRecommendations: true, quickQuestionsFeedback: true, quickQuestionsFeedbackV: 1 },
          futureIntegrations: {},
          allowedAdminEmails: [
            "akchauhan1172@gmail.com",
            "abhishekchauhan1172@gmail.com",
            "thomasramesh449@gmail.com",
            "sudhanshukr388@gmail.com",
            "piyushkumar.prog@gmail.com"
          ],
          contactEmail: "akchauhan1172@gmail.com",
        }
      });
    }

    const mappedSettings = {
      _id: settings.id,
      maintenanceMode: settings.maintenanceMode,
      homepageAnnouncement: settings.homepageAnnouncement,
      geminiKeyPlaceholder: settings.geminiKeyPlaceholder,
      featureFlags: settings.featureFlags,
      futureIntegrations: settings.futureIntegrations,
      allowedAdminEmails: settings.allowedAdminEmails,
      contactEmail: settings.contactEmail,
      lastCrawlAt: settings.lastCrawlAt,
      createdAt: settings.createdAt,
      updatedAt: settings.updatedAt
    };

    return NextResponse.json({
      success: true,
      data: mappedSettings,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load settings");
  }
}

export async function POST(req: NextRequest) {
  try {
    // High-risk action (platform settings): Layer 2 + 3 + step-up window.
    const stepUp = await requireAdminWithStepUp(req);
    if (stepUp.errorResponse) return stepUp.errorResponse;
    const admin = stepUp.admin;

    const body = await req.json();

    // Read current flags before upsert (needed for Quick Questions campaign versioning).
    const current = await prisma.settings.findUnique({
      where: { settingsId: "global" },
      select: { featureFlags: true },
    });

    const updateData: any = {};
    if (body.maintenanceMode !== undefined) updateData.maintenanceMode = body.maintenanceMode;
    if (body.homepageAnnouncement !== undefined) updateData.homepageAnnouncement = body.homepageAnnouncement;
    if (body.geminiKeyPlaceholder !== undefined) updateData.geminiKeyPlaceholder = body.geminiKeyPlaceholder;
    if (body.featureFlags !== undefined) {
      // Quick Questions campaign versioning: bump the version when the flag is
      // toggled OFF -> ON so previously dismissed visitors become eligible again
      // (dismissible state lives client-side only, never in the DB).
      const prevFlags = (current?.featureFlags as Record<string, unknown>) || {};
      const nextFlags = (body.featureFlags as Record<string, unknown>) || {};
      const wasEnabled = prevFlags.quickQuestionsFeedback === true;
      const willBeEnabled = nextFlags.quickQuestionsFeedback === true;
      if (!wasEnabled && willBeEnabled) {
        const prevV = typeof prevFlags.quickQuestionsFeedbackV === "number" ? prevFlags.quickQuestionsFeedbackV : 0;
        nextFlags.quickQuestionsFeedbackV = prevV + 1;
      }
      updateData.featureFlags = nextFlags;
    }
    if (body.futureIntegrations !== undefined) updateData.futureIntegrations = body.futureIntegrations;
    if (body.allowedAdminEmails !== undefined) updateData.allowedAdminEmails = body.allowedAdminEmails;
    if (body.contactEmail !== undefined) updateData.contactEmail = body.contactEmail;

    const settings = await prisma.settings.upsert({
      where: { settingsId: "global" },
      update: updateData,
      create: {
        settingsId: "global",
        maintenanceMode: body.maintenanceMode || false,
        homepageAnnouncement: body.homepageAnnouncement || "",
        geminiKeyPlaceholder: body.geminiKeyPlaceholder || "",
        featureFlags: body.featureFlags || { resumeParsing: true, scraperEnabled: true, aiRecommendations: true, quickQuestionsFeedback: true, quickQuestionsFeedbackV: 1 },
        futureIntegrations: body.futureIntegrations || {},
        allowedAdminEmails: body.allowedAdminEmails || [],
        contactEmail: body.contactEmail || "akchauhan1172@gmail.com",
      }
    });

    // Invalidate announcement cache when admin updates announcement settings
    if (body.homepageAnnouncement !== undefined) {
      revalidateTag("announcement", "max");
    }

    // Invalidate feedback-config cache so Quick Questions toggle takes effect
    // on the frontend immediately instead of after the 5-minute cache window.
    if (body.featureFlags !== undefined) {
      revalidateTag("feedback-config", "max");
    }

    const mappedSettings = {
      _id: settings.id,
      maintenanceMode: settings.maintenanceMode,
      homepageAnnouncement: settings.homepageAnnouncement,
      geminiKeyPlaceholder: settings.geminiKeyPlaceholder,
      featureFlags: settings.featureFlags,
      futureIntegrations: settings.futureIntegrations,
      allowedAdminEmails: settings.allowedAdminEmails,
      contactEmail: settings.contactEmail,
      lastCrawlAt: settings.lastCrawlAt,
      createdAt: settings.createdAt,
      updatedAt: settings.updatedAt
    };

    return NextResponse.json({
      success: true,
      message: "Platform settings updated successfully",
      data: mappedSettings,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to save settings");
  }
}
