import type { Metadata } from "next";
import {
  listPublishedTests,
  listActiveSkills,
} from "@/lib/skillcheck/gov-queries";
import { TestLibraryClient } from "@/components/skillcheck/test-library-client";

export const metadata: Metadata = {
  title: "SkillCheck Library | Gohyred",
  description: "Browse all available Gohyred SkillCheck assessments.",
};

export const dynamic = "force-dynamic";

export default async function TestLibraryPage() {
  let tests: Awaited<ReturnType<typeof listPublishedTests>> = [];
  let skills: Awaited<ReturnType<typeof listActiveSkills>> = [];
  let dbError = false;
  try {
    [tests, skills] = await Promise.all([listPublishedTests(), listActiveSkills()]);
  } catch (err) {
    console.error("[skillcheck library]", err);
    dbError = true;
  }
  return (
    <TestLibraryClient
      tests={tests}
      categories={[...new Set(skills.map((s) => s.category))]}
      error={dbError}
    />
  );
}
