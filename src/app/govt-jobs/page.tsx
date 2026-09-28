import { Metadata } from 'next';
import { Building2 } from 'lucide-react';
import { GovtJobsClient } from './jobs-client';
import { getOrRebuildGovtJobsDataset } from '@/lib/govt-jobs-cache';
import { cookies } from 'next/headers';
import { GovtJobsLang } from '@/lib/govt-jobs-i18n';

export const metadata: Metadata = {
  title: 'Government Jobs | Gohyred',
  description: 'Find verified government job opportunities, admit cards, and admissions from official sources.',
};

// Revalidate statically cached page every 30 minutes (1800s)
export const revalidate = 1800;

export default async function GovtJobsPage() {
  const cookieStore = await cookies();
  const cookieLang = cookieStore.get('govt_jobs_lang')?.value;
  const initialLang: GovtJobsLang = (cookieLang === 'hi' || cookieLang === 'en') ? (cookieLang as GovtJobsLang) : 'en';

  // Retrieve base dataset via 3-Layer Single-Flight Cache (0 redundant DB queries)
  const dataset = await getOrRebuildGovtJobsDataset();
  const initialLatestJobs = dataset.latestJobs || [];
  const initialAdmissions = dataset.admissions || [];
  const initialCategoryCounts = dataset.categoryCounts || {};

  return (
    <div className="min-h-screen bg-background pb-20">
      {/* Main Content Area */}
      <main className="w-full pt-0 pb-8">
        {!process.env.NEXT_PUBLIC_GOV_SUPABASE_URL ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-12">
            <div className="bg-card border border-border/50 border-dashed rounded-3xl p-12 text-center">
              <Building2 className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
              <h2 className="text-2xl font-bold text-foreground mb-2">Supabase URL Missing</h2>
              <p className="text-muted-foreground max-w-md mx-auto mb-6">
                You need to add your Supabase credentials to <code>.env</code>.
              </p>
            </div>
          </div>
        ) : (
          <GovtJobsClient 
            initialLatestJobs={initialLatestJobs}
            initialAdmissions={initialAdmissions}
            initialLang={initialLang}
            initialCategoryCounts={initialCategoryCounts}
          />
        )}
      </main>
    </div>
  );
}
