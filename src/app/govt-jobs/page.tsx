import { Metadata } from 'next';
import { Building2 } from 'lucide-react';
import { GovtJobsClient } from './jobs-client';
import { getOrRebuildGovtJobsDataset } from '@/lib/govt-jobs-cache';
import { GovtJobsLang } from '@/lib/govt-jobs-i18n';

export const metadata: Metadata = {
  title: 'Government Jobs 2026: Sarkari Naukri, Admit Card & Admission | Gohyred',
  description: 'Find latest government jobs 2026 for SSC, UPSC, Railway, Bank, State PSC, Defence and Teaching. Verified notifications, last dates and direct apply links.',
  keywords: 'government jobs, sarkari naukri, govt jobs, sarkari result, admit card, admissions, govt job alerts, upsc, ssc, railway jobs, bank jobs, latest govt jobs, govt job preparation',
  alternates: {
    canonical: 'https://www.gohyred.com/govt-jobs',
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: 'Government Jobs 2026: Sarkari Naukri, Admit Card & Admission | Gohyred',
    description: 'Find latest government jobs 2026 for SSC, UPSC, Railway, Bank, State PSC, Defence and Teaching. Verified notifications, last dates and direct apply links.',
    url: 'https://www.gohyred.com/govt-jobs',
    type: 'website',
    images: [
      {
        url: 'https://www.gohyred.com/og-image.jpg',
        width: 1200,
        height: 630,
        alt: 'Gohyred Government Jobs',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Government Jobs 2026: Sarkari Naukri, Admit Card & Admission | Gohyred',
    description: 'Find latest government jobs 2026 for SSC, UPSC, Railway, Bank, State PSC, Defence and Teaching. Verified notifications, last dates and direct apply links.',
    images: ['https://www.gohyred.com/og-image.jpg'],
  },
};

// Revalidate statically cached page every 30 minutes (1800s)
export const revalidate = 1800;

export default async function GovtJobsPage() {
  const initialLang: GovtJobsLang = 'en';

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
