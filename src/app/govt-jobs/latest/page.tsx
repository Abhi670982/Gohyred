import { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Building2, Search } from 'lucide-react';
import { govPublicClient } from '@/lib/supabase-gov/public';
import { enrichGovtJob, isGovtJobExpired } from '@/lib/govt-jobs-utils';
import { GovtJobCard } from '@/components/govt-jobs/govt-job-card';
import { GovtJobsLang } from '@/lib/govt-jobs-i18n';

export const metadata: Metadata = {
  title: 'All Latest Jobs | Gohyred',
  description: 'Browse all verified latest government jobs and notifications.',
};

export const revalidate = 60;

export default async function LatestJobsPage() {
  const cookieStore = await cookies();
  const cookieLang = cookieStore.get('govt_jobs_lang')?.value;
  const lang: GovtJobsLang = (cookieLang === 'hi' || cookieLang === 'en') ? (cookieLang as GovtJobsLang) : 'en';

  const { data: rawItems } = await govPublicClient
    .from('job_postings')
    .select(`
      id, 
      title, 
      slug,
      created_at, 
      application_start,
      application_end,
      apply_url,
      official_url,
      notification_url,
      total_vacancies,
      fee,
      eligibility,
      extracted_json,
      organizations (name, short_name, state),
      sources (name)
    `)
    .eq('status', 'published')
    .order('created_at', { ascending: false })
    .limit(200);

  const activeItems = (rawItems || [])
    .filter((j: any) => j.sources?.name === 'Sarkari Result Latest Jobs' || !j.sources?.name?.toLowerCase().includes('admission'))
    .filter((item) => !isGovtJobExpired(item))
    .map(enrichGovtJob);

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
            <div className="bg-violet-500/20 p-3 rounded-2xl">
              <Building2 className="w-8 h-8 text-violet-600 dark:text-violet-400" />
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl md:text-4xl font-extrabold text-foreground">
                  {lang === 'hi' ? 'सभी नवीनतम सरकारी नौकरियाँ' : 'All Latest Government Jobs'}
                </h1>
              </div>
              <p className="text-sm text-muted-foreground mt-1">
                {lang === 'hi'
                  ? 'सभी सरकारी विभागों से सत्यापित भर्ती अधिसूचनाएँ'
                  : 'Verified recruitment notifications across all central and state departments'}
              </p>
            </div>
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        {activeItems.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground bg-card rounded-2xl border border-border/50 flex flex-col items-center justify-center gap-3">
            <Search className="w-8 h-8 text-muted-foreground/60" />
            <p className="font-medium text-foreground">
              {lang === 'hi' ? 'कोई नौकरी उपलब्ध नहीं है' : 'No active jobs found'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {activeItems.map((job) => (
              <GovtJobCard
                key={job.id}
                job={job}
                jobType="job"
                lang={lang}
              />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
