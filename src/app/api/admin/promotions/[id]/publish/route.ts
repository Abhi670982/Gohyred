import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyAdmin } from "@/lib/admin-auth";
import { invalidateAdCache } from "@/lib/ad-cache";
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

// POST /api/admin/promotions/[id]/publish
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    let forceReplace = false;
    try {
      const body = await req.json();
      forceReplace = Boolean(body?.forceReplace);
    } catch {
      // Body may be empty if no options sent
    }

    const promoToPublish = await prisma.advertisingRequest.findUnique({
      where: { id },
    });

    if (!promoToPublish) {
      return NextResponse.json(
        { success: false, error: "Promotion not found" },
        { status: 404 }
      );
    }

    // Validation
    if (!promoToPublish.slot || !VALID_SLOTS.includes(promoToPublish.slot)) {
      return NextResponse.json(
        {
          success: false,
          error: `A valid slot must be selected before publishing (${VALID_SLOTS.join(", ")})`,
        },
        { status: 400 }
      );
    }

    if (!promoToPublish.companyName || !promoToPublish.companyName.trim()) {
      return NextResponse.json(
        { success: false, error: "Company name is required to publish" },
        { status: 400 }
      );
    }

    if (!promoToPublish.destinationUrl || !promoToPublish.destinationUrl.trim()) {
      return NextResponse.json(
        { success: false, error: "Destination URL is required to publish" },
        { status: 400 }
      );
    }

    const targetSlot = promoToPublish.slot;

    // Check for conflict: is there already an APPROVED promotion in this slot?
    const existingOccupant = await prisma.advertisingRequest.findFirst({
      where: {
        id: { not: id },
        slot: targetSlot,
        status: "APPROVED",
      },
      select: {
        id: true,
        companyName: true,
        logoUrl: true,
        adTitle: true,
        destinationUrl: true,
        slot: true,
        startDate: true,
        endDate: true,
      },
    });

    if (existingOccupant && !forceReplace) {
      return NextResponse.json(
        {
          success: false,
          conflict: true,
          message: `Slot ${targetSlot} is currently occupied by ${existingOccupant.companyName}.`,
          occupiedBy: existingOccupant,
        },
        { status: 409 }
      );
    }

    // Atomic Transaction: replace occupant (if any) and publish target promotion
    const [publishedPromo] = await prisma.$transaction([
      prisma.advertisingRequest.update({
        where: { id },
        data: {
          status: "APPROVED",
          approvedAt: new Date(),
        },
      }),
      ...(existingOccupant
        ? [
            prisma.advertisingRequest.update({
              where: { id: existingOccupant.id },
              data: {
                status: "CANCELLED",
                cancelledAt: new Date(),
              },
            }),
          ]
        : []),
    ]);

    // Invalidate public ad cache so new live ad displays immediately without deployment
    invalidateAdCache();

    return NextResponse.json({
      success: true,
      data: publishedPromo,
      message: existingOccupant
        ? `Successfully replaced ${existingOccupant.companyName} and published ${publishedPromo.companyName} to ${targetSlot}.`
        : `Successfully published ${publishedPromo.companyName} to ${targetSlot}.`,
    });
  } catch (error: any) {
    console.error("[Admin Promotions Publish] Internal Error:", error?.message || error);
    return NextResponse.json(
      { success: false, error: "Failed to publish promotion. Please try again." },
      { status: 500 }
    );
  }
}
