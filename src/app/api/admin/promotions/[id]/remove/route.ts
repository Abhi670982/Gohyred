import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyAdmin } from "@/lib/admin-auth";
import { invalidateAdCache } from "@/lib/ad-cache";

export const dynamic = "force-dynamic";

// POST /api/admin/promotions/[id]/remove
// Deactivates/unpublishes a live promotion from its slot while preserving historical record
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

    const promo = await prisma.advertisingRequest.findUnique({
      where: { id },
    });

    if (!promo) {
      return NextResponse.json(
        { success: false, error: "Promotion not found" },
        { status: 404 }
      );
    }

    // Deactivate / Cancel to free up the slot while preserving DB record history
    const updatedPromo = await prisma.advertisingRequest.update({
      where: { id },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
      },
    });

    // Invalidate cache immediately so public widget reflects the freed slot
    invalidateAdCache();

    return NextResponse.json({
      success: true,
      data: updatedPromo,
      message: `Promotion for ${promo.companyName} removed from ${promo.slot || "slot"}.`,
    });
  } catch (error: any) {
    console.error("[Admin Promotions Remove] Internal Error:", error?.message || error);
    return NextResponse.json(
      { success: false, error: "Failed to remove promotion. Please try again." },
      { status: 500 }
    );
  }
}
