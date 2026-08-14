import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import SharedJobView from '@/components/shared-job-view';

interface SharedJobPageProps {
  params: Promise<{
    shareId: string;
  }>;
}

export default async function SharedJobPage({ params }: SharedJobPageProps) {
  const { shareId } = await params;

  // Try to find the job by ID (shareId is the job ID)
  const job = await prisma.job.findUnique({
    where: { id: shareId },
  });

  if (!job || !job.isActive) {
    notFound();
  }

  return <SharedJobView job={job} />;
}

export async function generateMetadata({ params }: SharedJobPageProps) {
  const { shareId } = await params;
  
  const job = await prisma.job.findUnique({
    where: { id: shareId },
    select: {
      title: true,
      company: true,
    },
  });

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
