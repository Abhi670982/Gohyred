import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { getResultForAttempt } from "@/lib/skillcheck/gov-queries";
import { ResultClient } from "@/components/skillcheck/result-client";

export const metadata: Metadata = {
  title: "Your Result | Gohyred SkillCheck",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

export default async function ResultPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in?redirect_url=/skillcheck");
  const { id } = await params;

  let result = null;
  let error: string | null = null;
  try {
    result = await getResultForAttempt(userId, id);
  } catch (err: any) {
    error = err?.message ?? "Result unavailable";
  }

  return (
    <ResultClient
      result={result}
      error={error}
      attemptId={id}
    />
  );
}
