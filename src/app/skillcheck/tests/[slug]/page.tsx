import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { getPublishedTestBySlug } from "@/lib/skillcheck/gov-queries";
import { TestDetailClient } from "@/components/skillcheck/test-detail-client";

interface Props {
  params: Promise<{ slug: string }>;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  try {
    const test = await getPublishedTestBySlug(slug, null);
    if (!test) return { title: "Test not found | Gohyred SkillCheck" };
    return {
      title: `${test.title} | Gohyred SkillCheck`,
      description: test.description ?? undefined,
    };
  } catch {
    return { title: "SkillCheck | Gohyred" };
  }
}

export default async function TestDetailPage({ params }: Props) {
  const { slug } = await params;
  const { userId } = await auth();
  let test = null;
  try {
    test = await getPublishedTestBySlug(slug, userId);
  } catch (err) {
    console.error("[skillcheck detail]", err);
    throw new Error("SkillCheck is temporarily unavailable");
  }
  if (!test) notFound();
  return <TestDetailClient test={test} />;
}
