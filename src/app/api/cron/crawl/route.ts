import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Hourly Asynchronous Background Job Crawler Cron
 * Route disabled in favor of GitHub Actions scheduler.
 */
export async function POST(req: NextRequest) {
  return NextResponse.json(
    {
      success: false,
      error: "Cron crawl route is disabled. GitHub Actions is the authoritative portal scheduler."
    },
    { status: 410 }
  );
}

export async function GET(req: NextRequest) {
  return POST(req);
}
