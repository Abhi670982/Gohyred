import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { LiveTestClient } from "@/components/skillcheck/live-test-client";

export const metadata: Metadata = {
  title: "SkillCheck in progress | Gohyred",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

export default async function AttemptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in?redirect_url=/skillcheck");
  const { id } = await params;
  // h-[calc(100vh-3.5rem)] shell inside LiveTestClient expects no extra page padding.
  return <LiveTestClient attemptId={id} />;
}
