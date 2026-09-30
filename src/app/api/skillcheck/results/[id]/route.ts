import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getResultForAttempt, AttemptError } from "@/lib/skillcheck/gov-queries";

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
    const result = await getResultForAttempt(userId, id); // ownership enforced inside
    return NextResponse.json(result);
  } catch (err: any) {
    if (err instanceof AttemptError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 404 });
    }
    console.error("[api/skillcheck/results/:id]", err?.message ?? err);
    return NextResponse.json({ error: "Could not load the result" }, { status: 500 });
  }
}
