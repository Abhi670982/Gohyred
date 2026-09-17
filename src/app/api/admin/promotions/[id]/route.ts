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

// Helper to safely parse dates in various formats (YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, ISO)
function parseSafeDate(dateInput: any, fallbackDate: Date): Date {
  if (!dateInput) return fallbackDate;
  if (dateInput instanceof Date && !isNaN(dateInput.getTime())) return dateInput;
  if (typeof dateInput === "string") {
    const trimmed = dateInput.trim();
    if (!trimmed) return fallbackDate;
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

// PATCH /api/admin/promotions/[id]
// If promotion is DRAFT: updates in place.
// If promotion is LIVE (APPROVED): creates/updates a staged DRAFT without mutating the LIVE record!
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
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
      placement,
      slot,
      startDate,
      endDate,
      adminNotes,
    } = body;

    // Map legacy FIND_JOBS to FIND_JOBS_1 if passed
    const targetSlot: PromotionSlot | undefined = slot === "FIND_JOBS" ? "FIND_JOBS_1" : slot;

    if (targetSlot && !VALID_SLOTS.includes(targetSlot)) {
      return NextResponse.json(
        { success: false, error: `Invalid slot. Must be one of: ${VALID_SLOTS.join(", ")}` },
        { status: 400 }
      );
    }

    const existingPromo = await prisma.advertisingRequest.findUnique({
      where: { id },
    });

    if (!existingPromo) {
      return NextResponse.json(
        { success: false, error: "Promotion not found" },
        { status: 404 }
      );
    }

    // If existing promotion is already LIVE (APPROVED):
    // LIVE EDIT FLOW: Do NOT modify live record directly. Create a staged DRAFT version.
    if (existingPromo.status === "APPROVED") {
      const stagedDraft = await prisma.advertisingRequest.create({
        data: {
          companyName: companyName !== undefined ? companyName.trim() : existingPromo.companyName,
          destinationUrl: destinationUrl !== undefined ? destinationUrl.trim() : existingPromo.destinationUrl,
          companyWebsite: companyWebsite !== undefined ? companyWebsite.trim() : existingPromo.companyWebsite,
          companyEmail: companyEmail !== undefined ? companyEmail.trim() : existingPromo.companyEmail,
          logoUrl: logoUrl !== undefined ? (logoUrl?.trim() || null) : existingPromo.logoUrl,
          adTitle: adTitle !== undefined ? adTitle.trim() : existingPromo.adTitle,
          adDescription: adDescription !== undefined ? adDescription.trim() : existingPromo.adDescription,
          description: existingPromo.description,
          ctaText: ctaText !== undefined ? ctaText?.trim() : existingPromo.ctaText,
          placement: placement || existingPromo.placement,
          slot: targetSlot !== undefined ? targetSlot : existingPromo.slot,
          startDate: startDate ? parseSafeDate(startDate, existingPromo.startDate) : existingPromo.startDate,
          endDate: endDate ? parseSafeDate(endDate, existingPromo.endDate) : existingPromo.endDate,
          status: "DRAFT",
          adminNotes: adminNotes !== undefined ? adminNotes?.trim() : existingPromo.adminNotes,
        },
      });

      return NextResponse.json({
        success: true,
        data: stagedDraft,
        isStagedDraft: true,
        message: "Live promotion preserved. Created staged draft for preview.",
      });
    }

    // Existing promotion is DRAFT / PENDING - safe to update in place
    const updatedPromo = await prisma.advertisingRequest.update({
      where: { id },
      data: {
        ...(companyName !== undefined && { companyName: companyName.trim() }),
        ...(destinationUrl !== undefined && { destinationUrl: destinationUrl.trim() }),
        ...(companyWebsite !== undefined && { companyWebsite: companyWebsite.trim() }),
        ...(companyEmail !== undefined && { companyEmail: companyEmail.trim() }),
        ...(logoUrl !== undefined && { logoUrl: logoUrl?.trim() || null }),
        ...(adTitle !== undefined && { adTitle: adTitle.trim() }),
        ...(adDescription !== undefined && { adDescription: adDescription.trim() }),
        ...(ctaText !== undefined && { ctaText: ctaText?.trim() || null }),
        ...(placement !== undefined && { placement }),
        ...(targetSlot !== undefined && { slot: targetSlot }),
        ...(startDate && { startDate: parseSafeDate(startDate, existingPromo.startDate) }),
        ...(endDate && { endDate: parseSafeDate(endDate, existingPromo.endDate) }),
        ...(adminNotes !== undefined && { adminNotes: adminNotes?.trim() || null }),
      },
    });

    return NextResponse.json({
      success: true,
      data: updatedPromo,
      isStagedDraft: false,
    });
  } catch (error: any) {
    console.error("[Admin Promotions PATCH] Internal Error:", {
      message: error?.message,
      code: error?.code,
      meta: error?.meta,
      name: error?.name,
    });
    return NextResponse.json(
      { success: false, error: error?.message ? `Failed to update promotion: ${error.message}` : "Failed to update promotion. Please try again." },
      { status: 500 }
    );
  }
}
