import { NextResponse } from "next/server";

// ── PRODUCTION CONTAINMENT: Stats endpoint temporarily disabled ─────────
// This endpoint runs expensive GROUP BY queries on every call. It is
// currently unused by the frontend and was creating unnecessary DB load.
// To re-enable: restore the original implementation from git history.

export const dynamic = "force-static";

export async function GET() {
  return NextResponse.json(
    { success: false, disabled: true, error: "Stats temporarily unavailable." },
    { status: 410 },
  );
}
