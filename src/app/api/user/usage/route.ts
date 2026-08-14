import { NextResponse } from "next/server";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";
import { getPlanUsageSnapshot } from "@/lib/entitlements";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/usage
 * Returns the authenticated user's plan + live usage for every limited
 * feature. Counts come from the backend (job visit logs, search logs,
 * userUsage rows, saved_jobs) — never from the client.
 */
export async function GET() {
  try {
    const { user: mongoUser, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const snapshot = await getPlanUsageSnapshot(mongoUser.id);

    // ── Legacy shape (kept for backward-compat consumers) ────────────────────
    const legacyTodayUsage = Object.values(snapshot.featureUsage).reduce(
      (sum: number, v) => sum + (v as number),
      0
    );

    return NextResponse.json({
      success: true,
      data: {
        ...snapshot,
        todayUsage: legacyTodayUsage,
        limit: snapshot.daily.jobs.limit, // legacy: primary daily limit
        matchSkillsLimit: snapshot.daily.matchMySkills.limit,
        usageDate: snapshot.usageDate,
      },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to fetch usage data");
  }
}
