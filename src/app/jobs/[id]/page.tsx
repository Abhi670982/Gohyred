import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { prisma } from '@/lib/prisma';
import { JobDetailClient } from './job-detail-client';
import { DbJob } from '@/lib/api-helper';

interface PageProps {
  params: Promise<{ id: string }>;
}

/**
 * Narrow projection for the job detail page.
 *
 * Phase-9 egress fix: `findUnique` without a `select` was fetching every
 * column — including the full TOAST-resident `description` field — and
 * calling it TWICE per SSR render (once for generateMetadata, once for the
 * page itself).  We now:
 *
 *   1. Use `cache()` so the DB hit is de-duplicated within one request.
 *   2. Project only the columns this page actually uses.
 *
 * `description` is still included because it is required by:
 *   - JSON-LD  (JobPosting.description)
 *   - OG meta  (cleanDescription)
 *   - Client component  (initialJob.description)
 *   - JobDetailClient SEO rendering
 *
 * `descriptionHtml` was dropped from the schema entirely (migration
 * 20260927090000) and must NOT be referenced here.
 */
const JOB_DETAIL_SELECT = {
  id: true,
  title: true,
  company: true,
  companyLogo: true,
  companyColor: true,
  location: true,
  locationType: true,
  isRemote: true,
  salary: true,
  salaryMin: true,
  salaryMax: true,
  salaryCurrency: true,
  experience: true,
  experienceLevel: true,
  type: true,
  skills: true,
  postedAt: true,
  postedAtDate: true,
  description: true,          // Required: JSON-LD, OG meta, client render
  requirements: true,
  responsibilities: true,
  benefits: true,
  featured: true,
  category: true,
  source: true,
  applyUrl: true,
  isActive: true,
  expiresAt: true,
  createdAt: true,
  updatedAt: true,
  matchScore: true,
} as const;

function mapPrismaJobToDbJob(job: any): DbJob {
  return {
    _id: job.id,
    title: job.title,
    company: job.company,
    companyLogo: job.companyLogo || '',
    companyColor: job.companyColor || '#6366f1',
    location: job.location || '',
    locationType: (job.locationType || (job.isRemote ? 'remote' : 'onsite')) as any,
    salary: job.salary || '',
    salaryMin: job.salaryMin || 0,
    salaryMax: job.salaryMax || 0,
    experience: job.experience || '',
    experienceLevel: (job.experienceLevel || 'mid') as any,
    type:
      job.type === 'full_time' ? 'full-time'
        : job.type === 'part_time' ? 'part-time'
          : (job.type || 'full-time') as any,
    skills: Array.isArray(job.skills) ? job.skills : [],
    matchScore: job.matchScore || 85,
    postedAt: job.postedAt || 'Recently',
    postedAtDate: job.postedAtDate ? new Date(job.postedAtDate).toISOString() : undefined,
    description: job.description || '',
    requirements: Array.isArray(job.requirements) ? job.requirements : [],
    responsibilities: Array.isArray(job.responsibilities) ? job.responsibilities : [],
    benefits: Array.isArray(job.benefits) ? job.benefits : [],
    applicants: job.applicants || 12,
    featured: !!job.featured,
    category: job.category || 'Engineering',
    source: job.source || 'Direct',
    applyUrl: job.applyUrl || '',
    createdAt: (job.createdAt ? new Date(job.createdAt) : new Date()).toISOString(),
    updatedAt: (job.updatedAt ? new Date(job.updatedAt) : new Date()).toISOString(),
  };
}

/**
 * Cached, narrow-projected job fetch.
 * `cache()` deduplicates the DB call within a single SSR render so
 * generateMetadata and the page component share ONE query result.
 */
const getJobData = cache(async (id: string) => {
  let job = await prisma.job.findUnique({
    where: { id },
    select: JOB_DETAIL_SELECT,
  });

  if (!job) {
    job = await prisma.job.findFirst({
      where: { sourceId: id },
      orderBy: { createdAt: 'desc' },
      select: JOB_DETAIL_SELECT,
    });
  }

  return job;
});

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const job = await getJobData(id);

  if (!job || !job.isActive) {
    return {
      title: 'Job Not Found | Gohyred',
      description: 'The requested job opportunity is no longer available.',
    };
  }

  const title = `${job.title} at ${job.company} | Gohyred`;
  const locationStr = job.location || (job.isRemote ? 'Remote' : 'Worldwide');
  const cleanDescription = job.description
    ? job.description.slice(0, 160).replace(/\s+/g, ' ').trim() + '...'
    : `Apply for the ${job.title} position at ${job.company} in ${locationStr}. Find more verified jobs on Gohyred.`;

  const canonicalUrl = `https://www.gohyred.com/jobs/${job.id}`;

  return {
    title,
    description: cleanDescription,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description: cleanDescription,
      url: canonicalUrl,
      siteName: 'Gohyred',
      type: 'website',
      images: job.companyLogo && job.companyLogo.startsWith('http')
        ? [{ url: job.companyLogo, alt: `${job.company} logo` }]
        : [{ url: 'https://www.gohyred.com/og-image.png', alt: title }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: cleanDescription,
      images: job.companyLogo && job.companyLogo.startsWith('http')
        ? [job.companyLogo]
        : ['https://www.gohyred.com/og-image.png'],
    },
  };
}

export default async function JobDetailPage({ params }: PageProps) {
  const { id } = await params;
  const job = await getJobData(id);  // ← cache() hit: no extra DB round-trip

  if (!job || !job.isActive) {
    notFound();
  }

  const mappedJob = mapPrismaJobToDbJob(job);

  // Build Schema.org JobPosting structured data
  const jsonLd: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: job.description || `${job.title} position at ${job.company}`,
    datePosted: (job.postedAtDate || job.createdAt).toISOString(),
    hiringOrganization: {
      '@type': 'Organization',
      name: job.company,
      logo: job.companyLogo && job.companyLogo.startsWith('http') ? job.companyLogo : undefined,
    },
    jobLocationType: job.isRemote ? 'TELECOMMUTE' : undefined,
    jobLocation: job.isRemote
      ? undefined
      : {
          '@type': 'Place',
          address: {
            '@type': 'PostalAddress',
            addressLocality: job.location || 'Remote',
          },
        },
    applicantLocationRequirements: job.isRemote && job.location
      ? {
          '@type': 'Country',
          name: job.location,
        }
      : undefined,
    directApply: true,
  };

  if (job.expiresAt) {
    jsonLd.validThrough = job.expiresAt.toISOString();
  }

  if (job.type) {
    const typeUpper = job.type.toUpperCase();
    if (typeUpper.includes('FULL')) jsonLd.employmentType = 'FULL_TIME';
    else if (typeUpper.includes('PART')) jsonLd.employmentType = 'PART_TIME';
    else if (typeUpper.includes('CONTRACT')) jsonLd.employmentType = 'CONTRACTOR';
    else if (typeUpper.includes('INTERN')) jsonLd.employmentType = 'INTERN';
    else jsonLd.employmentType = 'FULL_TIME';
  }

  if (job.salaryMin || job.salaryMax) {
    jsonLd.baseSalary = {
      '@type': 'MonetaryAmount',
      currency: job.salaryCurrency || 'USD',
      value: {
        '@type': 'QuantitativeValue',
        minValue: job.salaryMin || undefined,
        maxValue: job.salaryMax || undefined,
        unitText: 'YEAR',
      },
    };
  }

  // Safely serialize JSON-LD to prevent script injection (e.g. </script>)
  const safeJsonLdString = JSON.stringify(jsonLd).replace(/</g, '\\u003c');

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString }}
      />
      <JobDetailClient initialJob={mappedJob} jobId={job.id} />
    </>
  );
}
