import { NextRequest, NextResponse } from "next/server";
import { getOrCreateMongoUser } from "@/lib/auth-sync";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let user: any = null;
  try {
    user = await getOrCreateMongoUser();
    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: "Please sign in to join the Pro waitlist.",
          code: "AUTHENTICATION_REQUIRED",
        },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const planName = body.planName || "Pro";

    // Defensive check for proWaitlist delegate
    const waitlistDelegate = (prisma as any).proWaitlist;
    if (!waitlistDelegate || typeof waitlistDelegate.findUnique !== "function") {
      console.error("[ProWaitlist API] prisma.proWaitlist is unavailable. Available properties on prisma:", Object.keys(prisma));
      return NextResponse.json(
        { success: false, error: "Database configuration error. Please try again.", message: "Failed to join waitlist." },
        { status: 500 }
      );
    }

    // Duplicate Protection: check if user is already on waitlist
    const existing = await waitlistDelegate.findUnique({
      where: { userId: user.id },
    });

    if (existing) {
      return NextResponse.json({
        success: true,
        alreadyJoined: true,
        message: "You're already on the waitlist.",
        data: {
          id: existing.id,
          joinedAt: existing.joinedAt.toISOString(),
          planName: existing.planName,
        },
      });
    }

    const entry = await waitlistDelegate.create({
      data: {
        userId: user.id,
        planName,
      },
    });

    return NextResponse.json({
      success: true,
      alreadyJoined: false,
      message: "Successfully joined the waitlist.",
      data: {
        id: entry.id,
        joinedAt: entry.joinedAt.toISOString(),
        planName: entry.planName,
      },
    });
  } catch (error: any) {
    // Handle concurrent duplicate insertion gracefully (P2002 = unique constraint violation)
    if (error?.code === "P2002" && user?.id) {
      try {
        const waitlistDelegate = (prisma as any).proWaitlist;
        const existing = await waitlistDelegate.findUnique({
          where: { userId: user.id },
        });
        if (existing) {
          return NextResponse.json({
            success: true,
            alreadyJoined: true,
            message: "You're already on the waitlist.",
            data: {
              id: existing.id,
              joinedAt: existing.joinedAt.toISOString(),
              planName: existing.planName,
            },
          });
        }
      } catch (innerErr) {
        console.error("[ProWaitlist API] Race condition recovery error:", innerErr);
      }
    }

    console.error("[ProWaitlist API] Genuine Failure:", error);
    return NextResponse.json(
      { success: false, error: "Failed to join waitlist.", message: "Failed to join waitlist." },
      { status: 500 }
    );
  }
}
