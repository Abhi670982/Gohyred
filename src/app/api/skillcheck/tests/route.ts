import { NextRequest, NextResponse } from "next/server";
import { listPublishedTests, listActiveSkills } from "@/lib/skillcheck/gov-queries";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get("category");
    const [tests, skills] = await Promise.all([
      listPublishedTests(),
      listActiveSkills(),
    ]);
    const filtered =
      category && category !== "All"
        ? tests.filter((t) => t.skill.category === category)
        : tests;
    const categories = [...new Set(skills.map((s) => s.category))];
    return NextResponse.json({ tests: filtered, categories });
  } catch (err: any) {
    console.error("[api/skillcheck/tests]", err?.message ?? err);
    return NextResponse.json(
      { error: "SkillCheck is temporarily unavailable" },
      { status: 503 }
    );
  }
}
