import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { submitAttempt, AttemptError } from "@/lib/skillcheck/gov-queries";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { userId } = await auth();
    if (!userId)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id } = await ctx.params;

    let body: { answers?: unknown };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }
    if (!body || typeof body.answers !== "object" || body.answers === null) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    // Server is authoritative: validates ownership, expiry, question membership,
    // and scores against the per-attempt snapshot key (labels stay A/B/C/D;
    // content-to-label mapping is fixed at attempt start).
    const result = await submitAttempt(userId, id, {
      answers: body.answers as Record<string, string>,
    });
    return NextResponse.json(result);
  } catch (err: any) {
    if (err instanceof AttemptError) {
      const status =
        err.code === "not_found" ? 404
        : err.code === "already_submitted" ? 409
        : 400;
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status }
      );
    }
    console.error("[api/skillcheck/attempts/:id/submit]", err?.message ?? err);
    return NextResponse.json({ error: "Could not submit the test" }, { status: 500 });
  }
}
