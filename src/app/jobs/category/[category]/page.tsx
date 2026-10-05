import { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, Briefcase } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { Button } from '@/components/ui/button';

export const revalidate = 3600;

function formatCategoryName(slug: string) {
  return slug
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }): Promise<Metadata> {
  const { category } = await params;
  const name = formatCategoryName(category);
  return {
    title: `Top ${name} Jobs 2026 | Apply Online | Gohyred`,
    description: `Browse the latest ${name} jobs. Find full-time, remote, and part-time opportunities for ${name} roles on Gohyred. Apply now!`,
    keywords: `${name} jobs, ${name} careers, remote ${name} jobs, best job portal for ${name}`,
    alternates: {
      canonical: `https://www.gohyred.com/jobs/category/${category}`,
    }
  };
}

export default async function CategoryJobsPage({ params }: { params: Promise<{ category: string }> }) {
  const { category } = await params;
  const name = formatCategoryName(category);

  const searchPattern = name.replace(' Jobs', ''); 
  
  const jobs = await prisma.job.findMany({
    where: {
      isActive: true,
      OR: [
        { title: { contains: searchPattern, mode: 'insensitive' } },
        { category: { contains: searchPattern, mode: 'insensitive' } }
      ]
    },
    orderBy: { createdAt: 'desc' },
    take: 30,
    select: {
      id: true,
      title: true,
      company: true,
      location: true,
      type: true,
      createdAt: true
    }
  });

  return (
    <div className="min-h-screen bg-background pb-20">
      <div className="bg-primary/5 py-10 md:py-12 border-b border-border/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <Link href="/jobs">
            <Button variant="ghost" className="mb-4 -ml-3 text-muted-foreground hover:text-foreground cursor-pointer">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to All Jobs
            </Button>
          </Link>
          <div className="flex items-center gap-4">
            <div className="bg-blue-500/10 p-3.5 rounded-2xl border border-blue-500/20">
              <Briefcase className="w-8 h-8 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h1 className="text-3xl md:text-4xl font-extrabold text-foreground tracking-tight">
                Latest {name} Jobs
              </h1>
              <p className="text-sm md:text-base text-muted-foreground mt-1">
                Find and apply for top opportunities matching "{name}" across leading companies.
              </p>
            </div>
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex items-center justify-between mb-6">
          <p className="text-sm font-medium text-muted-foreground">
            Showing {jobs.length} active opportunities
          </p>
        </div>

        {jobs.length === 0 ? (
          <div className="text-center py-16 bg-card border border-border rounded-2xl p-8">
            <Briefcase className="w-12 h-12 mx-auto text-muted-foreground mb-4 opacity-50" />
            <h3 className="text-lg font-semibold text-foreground">No Jobs Found</h3>
            <p className="text-sm text-muted-foreground mt-1">
              We couldn't find any active jobs for {name}. Please check back later.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {jobs.map(job => (
              <Link key={job.id} href={`/jobs/${job.id}`} className="block h-full cursor-pointer">
                <div className="bg-card hover:border-primary/50 transition-colors border border-border rounded-2xl p-6 h-full flex flex-col shadow-sm hover:shadow-md">
                  <h3 className="font-bold text-lg mb-1 line-clamp-2 text-foreground">{job.title}</h3>
                  <p className="text-muted-foreground mb-4 font-medium">{job.company}</p>
                  <div className="mt-auto flex flex-wrap gap-2 text-xs font-semibold">
                    {job.location && (
                      <span className="bg-muted text-muted-foreground px-2.5 py-1 rounded-md">{job.location}</span>
                    )}
                    {job.type && (
                      <span className="bg-primary/10 text-primary px-2.5 py-1 rounded-md uppercase tracking-wider">{job.type.replace('-', ' ')}</span>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
