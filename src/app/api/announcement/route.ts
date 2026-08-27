import { NextResponse } from "next/server";

// ── PRODUCTION CONTAINMENT: Announcement DB query temporarily disabled ──
// The announcement endpoint was querying the DB on every page load without
// caching, creating unnecessary load. Returning a static empty response
// keeps the UI stable while eliminating the DB work.
// To re-enable: uncomment the prisma import and restore the original logic.

export const dynamic = "force-static";
export const revalidate = 86400;

export async function GET() {
  return NextResponse.json({ success: true, data: null });
}
