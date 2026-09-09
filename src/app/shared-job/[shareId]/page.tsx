import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import SharedJobView from '@/components/shared-job-view';

// ─── Lightweight select: only fields actually rendered by SharedJobView ─────
// No description, requirements, responsibilities, benefits, salaryMin/Max,
// postedAt, postedAtDate, source, sourceCategory, or internal metadata.
const SHARED_JOB_SELECT = {
  id: true,
  title: true,
  company: true,
  companyLogo: true,
  companyColor: true,
  location: true,
  locationType: true,
  experienceLevel: true,
  type: true,
  category: true,
  applyUrl: true,
  isRemote: true,
  isActive: true,
} as const;

interface SharedJobPageProps {
  params: Promise<{
    shareId: string;
  }>;
}

export default async function SharedJobPage({ params }: SharedJobPageProps) {
  const { shareId } = await params;

  // Try to find the job by Prisma database ID first
  let job = await prisma.job.findUnique({
    where: { id: shareId },
    select: SHARED_JOB_SELECT,
  });

  // Fallback: portal jobs shared via sourceId (e.g. LinkedIn/Jooble external IDs)
  // When portal-job-card.tsx generates a share URL using sourceId instead of the
  // database id, the initial lookup above returns null. Try sourceId as fallback.
  if (!job) {
    job = await prisma.job.findFirst({
      where: { sourceId: shareId },
      orderBy: { createdAt: 'desc' },
      select: SHARED_JOB_SELECT,
    });
  }

  if (!job || !job.isActive) {
    notFound();
  }

  return (
    <>
      <SharedJobView job={job} />
    </>
  );
}

export async function generateMetadata({ params }: SharedJobPageProps) {
  const { shareId } = await params;
  
  let job = await prisma.job.findUnique({
    where: { id: shareId },
    select: {
      title: true,
      company: true,
    },
  });

  // Fallback to sourceId lookup (same as the page component)
  if (!job) {
    job = await prisma.job.findFirst({
      where: { sourceId: shareId },
      select: {
        title: true,
        company: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  if (!job) {
    return {
      title: 'Job Not Found | Gohyred',
    };
  }

  return {
    title: `${job.title} at ${job.company} | Shared Job | Gohyred`,
    description: `Check out this job opportunity: ${job.title} at ${job.company}`,
  };
}
