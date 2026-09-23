import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON payload" },
        { status: 400 }
      );
    }

    const { adId, placement, slot } = body || {};

    if (!adId || typeof adId !== "string" || !adId.trim()) {
      return NextResponse.json(
        { success: false, error: "Missing or invalid adId" },
        { status: 400 }
      );
    }

    if (!placement || typeof placement !== "string" || !placement.trim()) {
      return NextResponse.json(
        { success: false, error: "Missing or invalid placement" },
        { status: 400 }
      );
    }

    if (!slot || typeof slot !== "string" || !slot.trim()) {
      return NextResponse.json(
        { success: false, error: "Missing or invalid slot" },
        { status: 400 }
      );
    }

    const trimmedAdId = adId.trim();
    const trimmedPlacement = placement.trim().toUpperCase();
    const trimmedSlot = slot.trim().toUpperCase();

    // Verify the ad exists and satisfies Gohyred's active-ad eligibility criteria
    const ad = await prisma.advertisingRequest.findUnique({
      where: { id: trimmedAdId },
      select: {
        id: true,
        status: true,
        slot: true,
        startDate: true,
        endDate: true,
      },
    });

    const now = new Date();
    if (
      !ad ||
      ad.status !== "APPROVED" ||
      !ad.slot ||
      ad.startDate > now ||
      ad.endDate < now
    ) {
      return NextResponse.json(
        { success: false, error: "Advertisement not found or not currently active" },
        { status: 400 }
      );
    }

    // Record the click event
    await prisma.advertisingEvent.create({
      data: {
        adId: ad.id,
        eventType: "CLICK",
        placement: trimmedPlacement,
        slot: trimmedSlot,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("[Ad Analytics Click Tracking] Error:", error?.message || error);
    return NextResponse.json(
      { success: false, error: "Failed to record event" },
      { status: 500 }
    );
  }
}
