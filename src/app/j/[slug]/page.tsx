/**
 * Short-URL shared-job route: gohyred.com/j/<slug>
 *
 * Renders exactly the same SharedJobView used by /shared-job/[shareId].
 * No redirect hop — the full page is server-rendered here directly, which:
 *   - Avoids a round-trip 301 → page load latency
 *   - Keeps the canonical URL clean (OG tags use /j/<slug>)
 *   - Works correctly with the isPublicContentRoute check in layout-wrapper
 *
 * Old /shared-job/<uuid> URLs continue to work via their own page.tsx.
 */

import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getSharedJobBySlug } from '@/lib/shared-job';
import SharedJobView from '@/components/shared-job-view';

interface ShortSharePageProps {
  params: Promise<{ slug: string }>;
}

export default async function ShortSharePage({ params }: ShortSharePageProps) {
  const { slug } = await params;

  const result = await getSharedJobBySlug(slug);
  if (!result) notFound();

  return <SharedJobView job={result.job} shareSlug={slug} />;
}

export async function generateMetadata({
  params,
}: ShortSharePageProps): Promise<Metadata> {
  const { slug } = await params;

  // React cache() means this call reuses the same Prisma result as the page —
  // zero extra DB queries.
  const result = await getSharedJobBySlug(slug);

  if (!result) {
    return { title: 'Job Not Found | Gohyred' };
  }

  const { job } = result;
  const title = `${job.title} at ${job.company} | Gohyred`;
  const description = `Check out this ${job.type.replace('_', '-')} role: ${job.title} at ${job.company}${job.location ? ` · ${job.location}` : ''}.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'website',
    },
    twitter: {
      card: 'summary',
      title,
      description,
    },
    // Canonical points to the short URL so search engines don't index both
    alternates: {
      canonical: `/j/${slug}`,
    },
  };
}
