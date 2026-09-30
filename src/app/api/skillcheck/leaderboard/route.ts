import { NextRequest, NextResponse } from "next/server";
import {
  getLeaderboard,
  type LeaderboardScope,
} from "@/lib/skillcheck/gov-queries";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const scopeParam = searchParams.get("scope") ?? "all";
    const scope: LeaderboardScope =
      scopeParam === "weekly" || scopeParam === "monthly" ? scopeParam : "all";
    const testSlug = searchParams.get("test");
    const entries = await getLeaderboard(scope, testSlug && testSlug !== "all" ? testSlug : null, 50);
    return NextResponse.json({ entries });
  } catch (err: any) {
    console.error("[api/skillcheck/leaderboard]", err?.message ?? err);
    return NextResponse.json(
      { error: "Could not load the leaderboard" },
      { status: 500 }
    );
  }
}
