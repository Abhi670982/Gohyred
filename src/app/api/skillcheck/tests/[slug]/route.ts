import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import {
  getPublishedTestBySlug,
  AttemptError,
  startAttempt,
} from "@/lib/skillcheck/gov-queries";
import { AttemptPolicyError, policyErrorStatus } from "@/lib/skillcheck/policy";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await ctx.params;
    const { userId } = await auth(); // null when signed out — policy degrades gracefully
    const test = await getPublishedTestBySlug(slug, userId);
    if (!test)
      return NextResponse.json({ error: "Test not found" }, { status: 404 });
    return NextResponse.json({ test });
  } catch (err: any) {
    console.error("[api/skillcheck/tests/:slug]", err?.message ?? err);
    return NextResponse.json(
      { error: "SkillCheck is temporarily unavailable" },
      { status: 503 }
    );
  }
}

/**
 * POST on this route starts an attempt (equivalent of POST /attempts with the
 * test identified by slug — keeps the public API surface small per spec §42).
 *
 * Primary policy enforcement point: returns structured, machine-readable
 * blocks — never raw DB errors:
 *   401 {code:"unauthenticated"}                    UNAUTHORIZED
 *   403 {allowed:false, reason:"ATTEMPT_LIMIT_REACHED", attemptsAllowed, attemptsUsed}
 *   403 {allowed:false, reason:"COOLDOWN_ACTIVE", availableAt, remainingSeconds}
 *   403 {allowed:false, reason:"TEST_UNAVAILABLE"}
 *   409 {allowed:false, reason:"ACTIVE_ATTEMPT_EXISTS"}
 *   200 attempt state                               (resume of active attempt)
 *   201 attempt state                               (fresh start)
 */
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string }> }
) {
  try {
    const { userId } = await auth();
    if (!userId)
      return NextResponse.json({ error: "Sign in to start this test" }, { status: 401 });
    const { slug } = await ctx.params;
    const state = await startAttempt(userId, slug);
    return NextResponse.json(state, { status: 201 });
  } catch (err: any) {
    if (err instanceof AttemptPolicyError) {
      return NextResponse.json(err.body, { status: policyErrorStatus(err.body.reason) });
    }
    if (err instanceof AttemptError) {
      const status =
        err.code === "unauthenticated" ? 401
        : err.code === "not_found" ? 404
        : err.code === "already_active" ? 200
        : 409;
      return NextResponse.json({ error: err.message, code: err.code }, { status });
    }
    console.error("[api/skillcheck/tests/:slug POST]", err?.message ?? err);
    return NextResponse.json(
      { error: "Could not start the test" },
      { status: 500 }
    );
  }
}
