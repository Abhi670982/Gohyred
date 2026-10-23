import { Metadata } from 'next';
import { ViewAllClient } from './view-all-client';
import { cookies } from 'next/headers';
import { GovtJobsLang } from '@/lib/govt-jobs-i18n';

export const metadata: Metadata = {
  title: 'All Government Jobs | Gohyred',
  description: 'View all government jobs with advanced filters and pagination.',
};

export default async function ViewAllJobsPage() {
  const cookieStore = await cookies();
  const cookieLang = cookieStore.get('govt_jobs_lang')?.value;
  const initialLang: GovtJobsLang = (cookieLang === 'hi' || cookieLang === 'en') ? (cookieLang as GovtJobsLang) : 'en';

  return (
    <div className="min-h-screen bg-background pb-20">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-8">
        <ViewAllClient initialLang={initialLang} />
      </main>
    </div>
  );
}
