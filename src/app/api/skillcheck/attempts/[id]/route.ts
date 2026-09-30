import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { loadAttempt, saveAnswers, AttemptError } from "@/lib/skillcheck/gov-queries";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { userId } = await auth();
    if (!userId)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    const state = await loadAttempt(userId, id); // ownership enforced inside
    return NextResponse.json(state);
  } catch (err: any) {
    if (err instanceof AttemptError) {
      const status = err.code === "not_found" ? 404 : 409;
      return NextResponse.json({ error: err.message, code: err.code }, { status });
    }
    console.error("[api/skillcheck/attempts/:id]", err?.message ?? err);
    return NextResponse.json({ error: "Could not load the attempt" }, { status: 500 });
  }
}

/** Debounced answer autosave (crash/timer-expiry safety; NOT per Next click). */
export async function PUT(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const { userId } = await auth();
    if (!userId)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body.answers !== "object" || body.answers === null)
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    await saveAnswers(userId, id, body.answers as Record<string, string>);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error("[api/skillcheck/attempts/:id PUT]", err?.message ?? err);
    return NextResponse.json({ error: "Could not save answers" }, { status: 500 });
  }
}
