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
      // Fetch approved + active campaigns
      ads = await prisma.advertisingRequest.findMany({
        where: {
          status: "APPROVED",
          startDate: { lte: now },
          endDate: { gte: now },
        },
        select: {
          id: true,
          companyName: true,
          logoUrl: true,
          adTitle: true,
          adDescription: true,
          ctaText: true,
          destinationUrl: true,
          bannerUrl: true,
          placement: true,
          industry: true,
          location: true,
        },
        orderBy: { createdAt: "desc" },
      });

      setCachedAds(ads);
    }

    const { searchParams } = new URL(req.url);
    const placement = searchParams.get("placement");
    let result = ads;

    if (placement === "startup-radar") {
      result = ads.filter((a: any) => a.placement === "startup-radar" || a.placement === "both");
    } else if (placement === "jobs") {
      result = ads.filter((a: any) => a.placement === "jobs" || a.placement === "both");
    }

    return NextResponse.json({ success: true, data: result });
  } catch (error: any) {
    console.error("[Advertising] Error:", error?.message || error);
    return NextResponse.json({ success: false, data: [] }, { status: 500 });
  }
}
