import { Metadata } from 'next';
import { Zap, Building2 } from 'lucide-react';
import { createClient } from '@supabase/supabase-js';
import { GovtJobsClient } from './jobs-client';
import { extractGovtJobDates } from '@/lib/govt-jobs-utils';

export const metadata: Metadata = {
  title: 'Government Jobs | Gohyred',
  description: 'Find verified government job opportunities, admit cards, and admissions from official sources.',
};

export const revalidate = 60; // Cache pre-rendered page for 60 seconds

const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || '';
const supabaseServiceKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseServiceKey);

export default async function GovtJobsPage() {
  let initialLatestJobs: any[] = [];
  let initialAdmissions: any[] = [];

  if (supabaseUrl) {
    try {
      const { data: jobs } = await supabase
        .from('job_postings')
        .select(`
          id, 
          title, 
          created_at, 
          application_start,
          application_end,
          extracted_json,
          organizations (name, short_name, state),
          sources (name)
        `)
        .eq('status', 'published')
        .order('created_at', { ascending: false })
        .limit(200);

      const mapJob = (j: any) => {
        const dates = extractGovtJobDates(j);
        return {
          id: j.id,
          title: j.title,
          created_at: j.created_at,
          startDate: dates.startDate,
          lastDate: dates.lastDate,
          organizations: j.organizations,
          sources: j.sources,
        };
      };

      initialLatestJobs = (jobs || []).filter((j: any) => j.sources?.name === 'Sarkari Result Latest Jobs').map(mapJob);
      initialAdmissions = (jobs || []).filter((j: any) => j.sources?.name === 'Sarkari Result Admission').map(mapJob);
    } catch (e) {
      console.error('Failed to pre-fetch govt jobs on server', e);
    }
  }

  return (
    <div className="min-h-screen bg-background pb-20">
      {/* Premium Hero Section */}
      <section className="pt-8 pb-4 md:pt-10 md:pb-6 relative">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 relative z-10 text-center">
          <span className="inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold bg-primary/10 text-primary mb-4 ring-1 ring-primary/20">
            <Zap className="w-3.5 h-3.5 mr-1.5" />
            Fastest Updates
          </span>
          <h1 className="text-2xl md:text-4xl font-extrabold tracking-tight mb-4 text-foreground leading-tight max-w-4xl mx-auto">
            Your Ultimate Portal for <br />
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-blue-600">
              Government Jobs & Admissions
            </span>
          </h1>
          <p className="text-sm md:text-base text-muted-foreground max-w-2xl mx-auto mb-4">
            Get the latest updates on Sarkari Jobs, Admissions, and Admit Cards across SSC, UPSC, IBPS, Railways, and State PSCs.
          </p>
        </div>
      </section>

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-0 pb-8">
        {!process.env.NEXT_PUBLIC_GOV_SUPABASE_URL ? (
          <div className="bg-card border border-border/50 border-dashed rounded-3xl p-12 text-center">
            <Building2 className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
            <h2 className="text-2xl font-bold text-foreground mb-2">Supabase URL Missing</h2>
            <p className="text-muted-foreground max-w-md mx-auto mb-6">
              You need to add your Supabase credentials to <code>.env</code>.
            </p>
          </div>
        ) : (
          <GovtJobsClient 
            initialLatestJobs={initialLatestJobs}
            initialAdmissions={initialAdmissions}
          />
        )}
      </main>
    </div>
  );
}
