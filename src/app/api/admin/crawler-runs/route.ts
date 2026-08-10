import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const runs = await prisma.crawlRun.findMany({
      orderBy: { startedAt: "desc" },
      take: 20,
    });

    const now = new Date();
    const todayUtcStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    const ranToday = runs.some((r) => r.startedAt >= todayUtcStart && (r.status === "SUCCESS" || r.status === "RUNNING"));
    const latestRun = runs[0] || null;

    return NextResponse.json({
      success: true,
      ranToday,
      latestRun,
      count: runs.length,
      runs,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
