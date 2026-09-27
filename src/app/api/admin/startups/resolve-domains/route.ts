import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { runDomainResolutionBatch } from "@/lib/startup-radar/domain-resolution";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const { admin, errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const body = await req.json().catch(() => ({}));
    const limit = typeof body.limit === "number" ? Math.min(100, Math.max(1, body.limit)) : 10;
    const dryRun = body.dryRun !== false; // default to true
    const startupIds = Array.isArray(body.startupIds) ? body.startupIds : undefined;

    const summary = await runDomainResolutionBatch({
      limit,
      dryRun,
      startupIds,
    });

    return NextResponse.json({
      success: true,
      summary,
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        error: err?.message || "Failed to run domain resolution",
      },
      { status: 500 }
    );
  }
}

