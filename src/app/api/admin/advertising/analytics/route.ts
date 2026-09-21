import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyAdmin } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const dateRange = searchParams.get("dateRange") || "all";
    const placement = searchParams.get("placement") || "ALL";
    const adId = searchParams.get("adId") || "ALL";

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    let filterDate: Date | null = null;
    if (dateRange === "today") {
      filterDate = startOfToday;
    } else if (dateRange === "7d") {
      filterDate = sevenDaysAgo;
    } else if (dateRange === "30d") {
      filterDate = thirtyDaysAgo;
    }

    // ── 1. Determine currently active ads ──────────────────────────────────
    const activeAdsWhere = {
      status: "APPROVED" as const,
      slot: { not: null },
      startDate: { lte: now },
      endDate: { gte: now },
    };

    const [activeAds, allPromotions, lifetimeAdClicks] = await Promise.all([
      // Active Ads
      prisma.advertisingRequest.findMany({
        where: activeAdsWhere,
        select: {
          id: true,
          companyName: true,
          adTitle: true,
          destinationUrl: true,
          placement: true,
          slot: true,
          status: true,
          startDate: true,
          endDate: true,
          createdAt: true,
          cancelledAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      // All Promotions for Ad History
      prisma.advertisingRequest.findMany({
        select: {
          id: true,
          companyName: true,
          adTitle: true,
          destinationUrl: true,
          placement: true,
          slot: true,
          status: true,
          startDate: true,
          endDate: true,
          createdAt: true,
          cancelledAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      // Lifetime click counts per ad for Ad History
      prisma.advertisingEvent.groupBy({
        by: ["adId"],
        where: { eventType: "CLICK" },
        _count: { _all: true },
      }),
    ]);

    const activeAdIds = activeAds.map((a: any) => a.id);

    // ── 2. Query Current Analytics (Active Ads Only) ────────────────────────
    const filteredCurrentWhere: any = {
      eventType: "CLICK",
      adId: { in: activeAdIds.length > 0 ? activeAdIds : ["none-active-placeholder-id"] },
    };
    if (filterDate) {
      filteredCurrentWhere.createdAt = { gte: filterDate };
    }
    if (placement && placement !== "ALL") {
      filteredCurrentWhere.placement = placement.toUpperCase();
    }
    if (adId && adId !== "ALL") {
      filteredCurrentWhere.adId = adId;
    }

    const activeBaseWhere: any = {
      eventType: "CLICK",
      adId: { in: activeAdIds.length > 0 ? activeAdIds : ["none-active-placeholder-id"] },
    };

    const [
      totalFilteredClicks,
      allTimeCurrentClicks,
      todayClicks,
      last7DaysClicks,
      last30DaysClicks,
      activeSlotCounts,
      activePlacementCounts,
      adSlotCounts,
    ] = await Promise.all([
      // Filtered total clicks for currently active ads
      prisma.advertisingEvent.count({
        where: filteredCurrentWhere,
      }),
      // All-time clicks belonging to currently active ads
      prisma.advertisingEvent.count({
        where: activeBaseWhere,
      }),
      // Today clicks for currently active ads
      prisma.advertisingEvent.count({
        where: { ...activeBaseWhere, createdAt: { gte: startOfToday } },
      }),
      // Last 7 days clicks for currently active ads
      prisma.advertisingEvent.count({
        where: { ...activeBaseWhere, createdAt: { gte: sevenDaysAgo } },
      }),
      // Last 30 days clicks for currently active ads
      prisma.advertisingEvent.count({
        where: { ...activeBaseWhere, createdAt: { gte: thirtyDaysAgo } },
      }),
      // Slot breakdown for currently active ads
      prisma.advertisingEvent.groupBy({
        by: ["placement", "slot"],
        where: filteredCurrentWhere,
        _count: { _all: true },
      }),
      // Placement breakdown for currently active ads
      prisma.advertisingEvent.groupBy({
        by: ["placement"],
        where: filteredCurrentWhere,
        _count: { _all: true },
      }),
      // Per-ad & slot counts for currently active ads
      prisma.advertisingEvent.groupBy({
        by: ["adId", "placement", "slot"],
        where: filteredCurrentWhere,
        _count: { _all: true },
      }),
    ]);

    // Build generic placementSlots structure for active ads
    const placementSlots: Record<string, { slots: Record<string, number>; total: number }> = {};

    if (placement === "ALL" || placement === "MAP_RADAR") {
      placementSlots["MAP_RADAR"] = {
        slots: {
          MAP_RADAR_1: 0,
          MAP_RADAR_2: 0,
          MAP_RADAR_3: 0,
          MAP_RADAR_4: 0,
          MAP_RADAR_5: 0,
        },
        total: 0,
      };
    }

    if (placement === "ALL" || placement === "JOBS") {
      placementSlots["JOBS"] = {
        slots: {
          JOBS_1: 0,
          JOBS_2: 0,
        },
        total: 0,
      };
    }

    for (const item of activeSlotCounts) {
      const p = item.placement;
      if (!placementSlots[p]) {
        placementSlots[p] = { slots: {}, total: 0 };
      }
      placementSlots[p].slots[item.slot] = item._count._all;
      placementSlots[p].total += item._count._all;
    }

    const mapRadar = placementSlots["MAP_RADAR"] || {
      slots: {
        MAP_RADAR_1: 0,
        MAP_RADAR_2: 0,
        MAP_RADAR_3: 0,
        MAP_RADAR_4: 0,
        MAP_RADAR_5: 0,
      },
      total: 0,
    };

    // Format Placement breakdown for active ads
    const placementBreakdown: Record<string, number> = {};
    for (const item of activePlacementCounts) {
      placementBreakdown[item.placement] = item._count._all;
    }

    // Map active ad metadata
    const activeAdMap = new Map<string, (typeof activeAds)[0]>();
    for (const ad of activeAds) {
      activeAdMap.set(ad.id, ad);
    }

    // Format active ad performance rows
    const performanceRows = adSlotCounts.map((item: any) => {
      const ad = activeAdMap.get(item.adId);
      return {
        adId: item.adId,
        companyName: ad?.companyName || "Unknown / Deleted Ad",
        adTitle: ad?.adTitle || "—",
        destinationUrl: ad?.destinationUrl || "—",
        placement: item.placement,
        slot: item.slot,
        status: ad?.status || "REMOVED",
        clicks: item._count._all,
      };
    });

    performanceRows.sort((a: any, b: any) => b.clicks - a.clicks);

    // ── 3. Build Ad History ────────────────────────────────────────────────
    const lifetimeClicksMap = new Map<string, number>();
    for (const item of lifetimeAdClicks) {
      lifetimeClicksMap.set(item.adId, item._count._all);
    }

    const history = allPromotions.map((promo: any) => {
      const isActive =
        promo.status === "APPROVED" &&
        promo.slot !== null &&
        promo.startDate <= now &&
        promo.endDate >= now;

      let displayStatus = promo.status as string;
      if (isActive) {
        displayStatus = "ACTIVE";
      } else if (promo.status === "APPROVED" && promo.endDate < now) {
        displayStatus = "EXPIRED";
      } else if (promo.status === "CANCELLED") {
        displayStatus = "REMOVED";
      }

      return {
        adId: promo.id,
        companyName: promo.companyName,
        adTitle: promo.adTitle || "—",
        destinationUrl: promo.destinationUrl || "—",
        placement: promo.placement,
        slot: promo.slot || "—",
        status: displayStatus,
        rawStatus: promo.status,
        isActive,
        totalClicks: lifetimeClicksMap.get(promo.id) || 0,
        createdAt: promo.createdAt.toISOString(),
        cancelledAt: promo.cancelledAt ? promo.cancelledAt.toISOString() : null,
        startDate: promo.startDate.toISOString(),
        endDate: promo.endDate.toISOString(),
      };
    });

    return NextResponse.json({
      success: true,
      data: {
        kpis: {
          totalClicks: totalFilteredClicks,
          allTimeTotalClicks: allTimeCurrentClicks,
          todayClicks,
          last7DaysClicks,
          last30DaysClicks,
          activeAdsCount: activeAds.length,
        },
        placementSlots,
        mapRadar,
        placements: placementBreakdown,
        performance: performanceRows,
        history,
        availableAds: allPromotions.map((a: any) => ({
          id: a.id,
          companyName: a.companyName,
          adTitle: a.adTitle,
          status: a.status,
          slot: a.slot,
        })),
      },
    });
  } catch (error: any) {
    console.error("[Admin Advertising Analytics] Error:", error?.message || error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch ad analytics" },
      { status: 500 }
    );
  }
}
