import { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Building2 } from 'lucide-react';
import { isGovtJobExpired } from '@/lib/govt-jobs-utils';
import { GovtJobCard } from '@/components/govt-jobs/govt-job-card';
import { GovtJobsLang } from '@/lib/govt-jobs-i18n';
import { getOrRebuildGovtJobsDataset } from '@/lib/govt-jobs-cache';

export const metadata: Metadata = {
  title: 'Latest Government Jobs | Sarkari Naukri Updates | Gohyred',
  description: 'Browse all verified and latest government jobs, recruitment advertisements, and notifications in India.',
  keywords: 'latest govt jobs, new sarkari naukri, government jobs 2026, upcoming govt jobs, central govt jobs, state govt jobs',
  alternates: {
    canonical: 'https://www.gohyred.com/govt-jobs/latest',
  },
};

export const revalidate = 1800;

export default async function LatestJobsPage() {
  const lang = 'en' as GovtJobsLang;

  // Use cached dataset (0 DB hits)
  const dataset = await getOrRebuildGovtJobsDataset();
  const activeItems = (dataset.latestJobs || []).filter((item) => !isGovtJobExpired(item));

  return (
    <div className="min-h-screen bg-background pb-20">
      <div className="bg-primary/5 py-10 md:py-12 border-b border-border/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <Link href="/govt-jobs">
            <Button variant="ghost" className="mb-4 -ml-3 text-muted-foreground hover:text-foreground cursor-pointer">
              <ArrowLeft className="w-4 h-4 mr-2" />
              {lang === 'hi' ? 'मुख्य पृष्ठ पर वापस जाएँ' : 'Back to Govt Jobs'}
            </Button>
          </Link>
          <div className="flex items-center gap-4">
            <div className="bg-blue-500/10 p-3.5 rounded-2xl border border-blue-500/20">
              <Building2 className="w-8 h-8 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h1 className="text-3xl md:text-4xl font-extrabold text-foreground tracking-tight">
                {lang === 'hi' ? 'नवीनतम सरकारी नौकरियाँ' : 'All Latest Govt Jobs'}
              </h1>
              <p className="text-sm md:text-base text-muted-foreground mt-1">
                {lang === 'hi' 
                  ? 'सभी विभागों के नवीनतम भर्ती विज्ञापन एवं ऑनलाइन आवेदन लिंक' 
                  : 'Official recruitments, notifications, and application portals across India'}
              </p>
            </div>
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex items-center justify-between mb-6">
          <p className="text-sm font-medium text-muted-foreground">
            {lang === 'hi' 
              ? `कुल ${activeItems.length} सक्रिय नौकरियाँ उपलब्ध हैं` 
              : `Showing ${activeItems.length} active opportunities`}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {activeItems.map((job) => (
            <GovtJobCard 
              key={job.id} 
              job={job} 
              jobType="job"
              layout="grid"
              lang={lang}
            />
          ))}
        </div>

        {activeItems.length === 0 && (
          <div className="text-center py-16 bg-card border border-border rounded-2xl p-8">
            <Building2 className="w-12 h-12 mx-auto text-muted-foreground mb-4 opacity-50" />
            <h3 className="text-lg font-semibold text-foreground">
              {lang === 'hi' ? 'कोई नौकरी नहीं मिली' : 'No Active Jobs Found'}
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              {lang === 'hi' ? 'कृपया कुछ समय बाद पुनः प्रयास करें।' : 'Please check back later for new openings.'}
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
