import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyAdmin } from "@/lib/admin-auth";
import { PromotionSlot } from "@prisma/client";

export const dynamic = "force-dynamic";

const VALID_SLOTS: PromotionSlot[] = [
  "TOP_SLOT_1",
  "TOP_SLOT_2",
  "BOTTOM_SLOT_1",
  "BOTTOM_SLOT_2",
  "BOTTOM_SLOT_3",
  "FIND_JOBS",
  "FIND_JOBS_1",
  "FIND_JOBS_2",
];

// GET /api/admin/promotions - Fetch all promotion slots & their active/draft promotions
export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    // Single query with selective fields to minimize Supabase egress
    const promotions = await prisma.advertisingRequest.findMany({
      where: {
        status: { in: ["APPROVED", "DRAFT", "PENDING"] },
      },
      select: {
        id: true,
        companyName: true,
        companyWebsite: true,
        companyEmail: true,
        logoUrl: true,
        adTitle: true,
        adDescription: true,
        ctaText: true,
        destinationUrl: true,
        bannerUrl: true,
        placement: true,
        slot: true,
        status: true,
        startDate: true,
        endDate: true,
        createdAt: true,
        updatedAt: true,
        approvedAt: true,
        adminNotes: true,
      },
      orderBy: { createdAt: "desc" },
    });

    const now = new Date();

    // Group promotions by explicit slots
    const slots: Record<PromotionSlot, {
      live: typeof promotions[0] | null;
      drafts: typeof promotions;
    }> = {
      TOP_SLOT_1: { live: null, drafts: [] },
      TOP_SLOT_2: { live: null, drafts: [] },
      BOTTOM_SLOT_1: { live: null, drafts: [] },
      BOTTOM_SLOT_2: { live: null, drafts: [] },
      BOTTOM_SLOT_3: { live: null, drafts: [] },
      FIND_JOBS: { live: null, drafts: [] },
      FIND_JOBS_1: { live: null, drafts: [] },
      FIND_JOBS_2: { live: null, drafts: [] },
    };

    const unassignedDrafts: typeof promotions = [];

    for (const promo of promotions) {
      if (promo.slot && VALID_SLOTS.includes(promo.slot)) {
        if (promo.status === "APPROVED") {
          // If multiple live ads exist for a slot (historical anomaly), pick the latest
          if (!slots[promo.slot].live) {
            slots[promo.slot].live = promo;
          }
        } else {
          slots[promo.slot].drafts.push(promo);
        }
      } else {
        if (promo.status !== "APPROVED") {
          unassignedDrafts.push(promo);
        }
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        slots,
        unassignedDrafts,
      },
    });
  } catch (error: any) {
    console.error("[Admin Promotions GET] Error:", error?.message || error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch promotions" },
      { status: 500 }
    );
  }
}

// Helper to safely parse dates in various formats (YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, ISO)
function parseSafeDate(dateInput: any, fallbackDate: Date): Date {
  if (!dateInput) return fallbackDate;
  if (dateInput instanceof Date && !isNaN(dateInput.getTime())) return dateInput;
  if (typeof dateInput === "string") {
    const trimmed = dateInput.trim();
    if (!trimmed) return fallbackDate;
    // Check if DD-MM-YYYY or DD/MM/YYYY format
    const ddmmyyyyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (ddmmyyyyMatch) {
      const day = parseInt(ddmmyyyyMatch[1], 10);
      const month = parseInt(ddmmyyyyMatch[2], 10) - 1;
      const year = parseInt(ddmmyyyyMatch[3], 10);
      const parsed = new Date(year, month, day);
      if (!isNaN(parsed.getTime())) return parsed;
    }
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) return d;
  }
  return fallbackDate;
}

// POST /api/admin/promotions - Create a new promotion as DRAFT
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const {
      companyName,
      destinationUrl,
      companyWebsite,
      companyEmail,
      logoUrl,
      adTitle,
      adDescription,
      ctaText,
      placement = "both",
      slot,
      startDate,
      endDate,
      adminNotes,
    } = body;

    if (!companyName || typeof companyName !== "string" || !companyName.trim()) {
      return NextResponse.json(
        { success: false, error: "Company name is required" },
        { status: 400 }
      );
    }

    if (!destinationUrl || typeof destinationUrl !== "string" || !destinationUrl.trim()) {
      return NextResponse.json(
        { success: false, error: "Destination URL is required" },
        { status: 400 }
      );
    }

    // Map legacy FIND_JOBS to FIND_JOBS_1 if passed
    const targetSlot: PromotionSlot | null = slot === "FIND_JOBS" ? "FIND_JOBS_1" : slot || null;

    if (targetSlot && !VALID_SLOTS.includes(targetSlot)) {
      return NextResponse.json(
        { success: false, error: `Invalid slot. Must be one of: ${VALID_SLOTS.join(", ")}` },
        { status: 400 }
      );
    }

    const now = new Date();
    const defaultStart = parseSafeDate(startDate, now);
    const defaultEnd = parseSafeDate(endDate, new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000));

    const newPromotion = await prisma.advertisingRequest.create({
      data: {
        companyName: companyName.trim(),
        destinationUrl: destinationUrl.trim(),
        companyWebsite: companyWebsite?.trim() || destinationUrl.trim(),
        companyEmail: companyEmail?.trim() || admin.email || "admin@jobfusion.local",
        logoUrl: logoUrl?.trim() || null,
        adTitle: adTitle?.trim() || companyName.trim(),
        adDescription: adDescription?.trim() || `${companyName.trim()} promotion`,
        description: `${companyName.trim()} promotional campaign created by Admin`,
        ctaText: ctaText?.trim() || "Learn More",
        placement: placement || "both",
        slot: targetSlot,
        startDate: defaultStart,
        endDate: defaultEnd,
        status: "DRAFT",
        adminNotes: adminNotes?.trim() || null,
      },
    });

    return NextResponse.json({
      success: true,
      data: newPromotion,
    });
  } catch (error: any) {
    console.error("[Admin Promotions POST] Internal Error:", {
      message: error?.message,
      code: error?.code,
      meta: error?.meta,
      name: error?.name,
    });
    return NextResponse.json(
      { success: false, error: error?.message ? `Failed to create promotion: ${error.message}` : "Failed to create promotion draft. Please try again." },
      { status: 500 }
    );
  }
}
