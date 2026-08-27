import { NextResponse } from "next/server";

// ── PRODUCTION CONTAINMENT: Dashboard matches temporarily disabled ──────
// This endpoint loads thousands of jobs into memory and runs expensive
// relevance scoring. It is currently unused by the frontend.
// To re-enable: restore the original implementation from git history.

export const dynamic = "force-static";

export async function GET() {
  return NextResponse.json(
    { success: false, disabled: true, error: "Matches temporarily unavailable." },
    { status: 410 },
  );
}
