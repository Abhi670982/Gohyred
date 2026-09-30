import type { Metadata } from "next";
import { listPublishedTests } from "@/lib/skillcheck/gov-queries";
import { LeaderboardClient } from "@/components/skillcheck/leaderboard-client";

export const metadata: Metadata = {
  title: "Leaderboard | Gohyred SkillCheck",
  description: "Top scores across Gohyred SkillCheck assessments.",
};
export const dynamic = "force-dynamic";

export default async function LeaderboardPage() {
  let tests: Awaited<ReturnType<typeof listPublishedTests>> = [];
  try {
    tests = await listPublishedTests();
  } catch (err) {
    console.error("[skillcheck leaderboard]", err);
  }
  return <LeaderboardClient tests={tests.map((t) => ({ slug: t.slug, title: t.title }))} />;
}
