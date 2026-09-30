import type { Metadata } from "next";
import { listPublishedTests } from "@/lib/skillcheck/gov-queries";
import { SkillCheckLandingClient } from "@/components/skillcheck/landing-client";

export const metadata: Metadata = {
  title: "SkillCheck — Prove Your Skills. Get Certified. | Gohyred",
  description:
    "Take skill-based assessments, earn verified certificates, and strengthen your Gohyred profile.",
};

export const dynamic = "force-dynamic";

export default async function SkillCheckLandingPage() {
  let tests: Awaited<ReturnType<typeof listPublishedTests>> = [];
  let dbError = false;
  try {
    tests = await listPublishedTests();
  } catch (err) {
    console.error("[skillcheck landing]", err);
    dbError = true;
  }
  return <SkillCheckLandingClient tests={tests} error={dbError} />;
}
