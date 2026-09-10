import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCachedAds, setCachedAds } from "@/lib/ad-cache";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const now = new Date();

    // Check cache
    const cached = getCachedAds();
    if (cached) {
      return NextResponse.json({ success: true, data: cached });
    }

    // Fetch approved + active campaigns
    const ads = await prisma.advertisingRequest.findMany({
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

    return NextResponse.json({ success: true, data: ads });
  } catch (error: any) {
    console.error("[Advertising] Error:", error?.message || error);
    return NextResponse.json({ success: false, data: [] }, { status: 500 });
  }
}
