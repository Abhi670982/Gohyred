import { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { Button } from '@/components/ui/button';
import { ArrowLeft, GraduationCap } from 'lucide-react';
import { isGovtJobExpired } from '@/lib/govt-jobs-utils';
import { GovtJobCard } from '@/components/govt-jobs/govt-job-card';
import { GovtJobsLang } from '@/lib/govt-jobs-i18n';
import { getOrRebuildGovtJobsDataset } from '@/lib/govt-jobs-cache';

export const metadata: Metadata = {
  title: 'All Admissions & Entrance Exams | Sarkari Admissions | Gohyred',
  description: 'Browse all national entrance examinations, university counselling, and admission forms for various courses in India.',
  keywords: 'admissions, entrance exams, university admissions, sarkari admissions, online admission form, counselling, cuet, jee, neet',
  alternates: {
    canonical: 'https://www.gohyred.com/govt-jobs/admissions',
  },
};

export const revalidate = 1800;

export default async function AdmissionsPage() {
  const cookieStore = await cookies();
  const cookieLang = cookieStore.get('govt_jobs_lang')?.value;
  const lang: GovtJobsLang = (cookieLang === 'hi' || cookieLang === 'en') ? (cookieLang as GovtJobsLang) : 'en';

  // Use cached dataset (0 DB hits)
  const dataset = await getOrRebuildGovtJobsDataset();
  const items = (dataset.admissions || []).filter((item) => !isGovtJobExpired(item));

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
            <div className="bg-emerald-500/10 p-3.5 rounded-2xl border border-emerald-500/20">
              <GraduationCap className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <h1 className="text-3xl md:text-4xl font-extrabold text-foreground tracking-tight">
                {lang === 'hi' ? 'प्रवेश परीक्षा एवं दाखिला' : 'All Admissions & Entrance Exams'}
              </h1>
              <p className="text-sm md:text-base text-muted-foreground mt-1">
                {lang === 'hi' 
                  ? 'विश्वविद्यालयों, राष्ट्रीय संस्थानों एवं काउंसलिंग के आधिकारिक पोर्टल' 
                  : 'Official entrance exams, degree admissions, and university counselling notifications'}
              </p>
            </div>
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex items-center justify-between mb-6">
          <p className="text-sm font-medium text-muted-foreground">
            {lang === 'hi' 
              ? `कुल ${items.length} सक्रिय प्रवेश सूचनाएँ उपलब्ध हैं` 
              : `Showing ${items.length} active admissions`}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {items.map((job) => (
            <GovtJobCard 
              key={job.id} 
              job={job} 
              jobType="admission"
              layout="grid"
              lang={lang}
            />
          ))}
        </div>

        {items.length === 0 && (
          <div className="text-center py-16 bg-card border border-border rounded-2xl p-8">
            <GraduationCap className="w-12 h-12 mx-auto text-muted-foreground mb-4 opacity-50" />
            <h3 className="text-lg font-semibold text-foreground">
              {lang === 'hi' ? 'कोई प्रवेश सूचना नहीं मिली' : 'No Admissions Found'}
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              {lang === 'hi' ? 'कृपया कुछ समय बाद पुनः प्रयास करें।' : 'Please check back later for updates.'}
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
