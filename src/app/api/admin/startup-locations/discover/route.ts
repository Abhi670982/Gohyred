import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { discoverHiringStartupsFromJobs } from "@/lib/startup-radar/hiring-discovery";
import { safeErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/startup-locations/discover
 *
 * Runs Hiring Startup discovery against existing eligible active Job records.
 * NEVER modifies the job crawler.
 */
export async function POST(req: NextRequest) {
  try {
    const { admin, errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse || !admin) {
      return errorResponse || NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const result = await discoverHiringStartupsFromJobs();

    return NextResponse.json({
      success: true,
      message: `Discovered ${result.companiesDiscovered} hiring company signal(s) (${result.startupsCreated} created, ${result.startupsUpdated} updated).`,
      data: result,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to run hiring startups discovery");
  }
}
