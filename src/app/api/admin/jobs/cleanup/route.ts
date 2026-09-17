import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import {
  CLEANUP_LOCK_KEY,
  CLEANUP_LOCK_TTL_SECONDS,
  getCleanupPreview,
  runCleanup,
  invalidateJobsCacheAfterCleanup,
  logCleanupActivity,
} from "@/lib/job-cleanup";
import { getRedisClient } from "@/lib/redis";

export const dynamic = "force-dynamic";

/**
 * Admin-only Job Database Cleanup.
 *
 *  - action: "preview" — READ-ONLY audit, never deletes.
 *  - action: "cleanup" — requires explicit `confirmed: true`; batched,
 *    capped, server-side deletion with post-run cache invalidation + audit log.
 */
export async function POST(req: NextRequest) {
  try {
    const { admin, errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    let body: { action?: string; confirmed?: boolean } = {};
    try {
      body = (await req.json()) as { action?: string; confirmed?: boolean };
    } catch {
      // malformed body → treat as missing required fields below
    }

    const action = body.action;

    if (action === "preview") {
      const preview = await getCleanupPreview();
      return NextResponse.json({ success: true, data: preview });
    }

    if (action === "cleanup") {
      if (body.confirmed !== true) {
        return NextResponse.json(
          { success: false, error: "Explicit confirmation required before deletion." },
          { status: 400 }
        );
      }

      // Concurrency guard — one cleanup at a time.
      const redis = getRedisClient();
      let acquired = true;
      if (redis) {
        try {
          const ok = await redis.set(CLEANUP_LOCK_KEY, "1", "EX", CLEANUP_LOCK_TTL_SECONDS, "NX");
          acquired = ok === "OK";
        } catch {
          acquired = true; // Redis unavailable → proceed (sequential batches are still safe)
        }
      }

      if (!acquired) {
        return NextResponse.json(
          { success: false, error: "Another cleanup is already running." },
          { status: 429 }
        );
      }

      try {
        const result = await runCleanup();

        if (result.deleted > 0) {
          await invalidateJobsCacheAfterCleanup();
          await logCleanupActivity(admin, result);
        }

        return NextResponse.json({ success: true, data: result });
      } finally {
        if (redis) {
          try {
            await redis.del(CLEANUP_LOCK_KEY);
          } catch {
            // non-fatal
          }
        }
      }
    }

    return NextResponse.json(
      { success: false, error: "Invalid action. Use 'preview' or 'cleanup'." },
      { status: 400 }
    );
  } catch (error: any) {
    console.error("[Jobs Cleanup] Error:", error?.message || error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || "Cleanup failed",
        code: "CLEANUP_FAILED",
      },
      { status: 500 }
    );
  }
}