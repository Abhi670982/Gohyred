import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCachedAds, setCachedAds } from "@/lib/ad-cache";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const now = new Date();

    // Check cache
    let ads = getCachedAds();
    if (!ads) {
      // Fetch approved + active campaigns with valid slot assignment
      ads = await prisma.advertisingRequest.findMany({
        where: {
          status: "APPROVED",
          slot: { not: null },
          startDate: { lte: now },
          endDate: { gte: now },
        },
        select: {
          id: true,
          companyName: true,
          companyWebsite: true,
          logoUrl: true,
          adTitle: true,
          adDescription: true,
          ctaText: true,
          destinationUrl: true,
          bannerUrl: true,
          placement: true,
          slot: true,
          industry: true,
          location: true,
        },
      });

      setCachedAds(ads);
    }

    const { searchParams } = new URL(req.url);
    const placement = searchParams.get("placement");
    const slot = searchParams.get("slot");

    if (slot) {
      if (slot === "FIND_JOBS") {
        const slotAds = ads.filter((a: any) => a.slot === "FIND_JOBS_1" || a.slot === "FIND_JOBS");
        return NextResponse.json({ success: true, data: slotAds });
      }
      const slotAds = ads.filter((a: any) => a.slot === slot);
      return NextResponse.json({ success: true, data: slotAds });
    }

    if (placement === "jobs") {
      // Deterministically resolve Position 1 (FIND_JOBS_1 or legacy FIND_JOBS) and Position 2 (FIND_JOBS_2)
      const pos1Promo = ads.find((a: any) => a.slot === "FIND_JOBS_1") || ads.find((a: any) => a.slot === "FIND_JOBS") || null;
      let pos2Promo = ads.find((a: any) => a.slot === "FIND_JOBS_2") || null;

      // Duplicate-brand safety protection: Never show the same brand on both positions
      if (pos1Promo && pos2Promo) {
        const brand1 = (pos1Promo.companyName || "").trim().toLowerCase();
        const brand2 = (pos2Promo.companyName || "").trim().toLowerCase();
        if (brand1 && brand1 === brand2) {
          pos2Promo = null; // Suppress duplicate brand on position 2; position 2 reverts to Free Slot
        }
      }

      return NextResponse.json({
        success: true,
        data: [pos1Promo, pos2Promo],
      });
    }

    if (placement === "startup-radar") {
      const radarAds = ads.filter(
        (a: any) =>
          a.slot !== "FIND_JOBS" &&
          a.slot !== "FIND_JOBS_1" &&
          a.slot !== "FIND_JOBS_2" &&
          (a.placement === "startup-radar" || a.placement === "both")
      );
      return NextResponse.json({ success: true, data: radarAds });
    }

    return NextResponse.json({ success: true, data: ads });
  } catch (error: any) {
    console.error("[Advertising] Error:", error?.message || error);
    return NextResponse.json({ success: false, data: [] }, { status: 500 });
  }
}
