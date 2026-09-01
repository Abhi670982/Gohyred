import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyAdmin } from "@/lib/admin-auth";
import { invalidateAdCache } from "@/lib/ad-cache";

export const dynamic = "force-dynamic";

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
    const { action, adminNotes } = body;

    if (!["approve", "reject"].includes(action)) {
      return NextResponse.json({ success: false, error: "Invalid action" }, { status: 400 });
    }

    const request = await prisma.advertisingRequest.findUnique({
      where: { id },
    });

    if (!request) {
      return NextResponse.json({ success: false, error: "Request not found" }, { status: 404 });
    }

    if (request.status !== "PENDING") {
      return NextResponse.json(
        { success: false, error: "Only pending requests can be reviewed" },
        { status: 400 }
      );
    }

    const updateData = action === "approve"
      ? { status: "APPROVED" as const, approvedAt: new Date(), adminNotes: adminNotes || null }
      : { status: "REJECTED" as const, rejectedAt: new Date(), adminNotes: adminNotes || null };

    await prisma.advertisingRequest.update({
      where: { id },
      data: updateData,
    });

    // Invalidate ad cache if approved
    if (action === "approve") {
      invalidateAdCache();
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("[Admin Advertising] Error:", error?.message || error);
    return NextResponse.json({ success: false, error: "Failed to update request" }, { status: 500 });
  }
}
