import { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Building2 } from 'lucide-react';
import { govPublicClient } from '@/lib/supabase-gov/public';

export const metadata: Metadata = {
  title: 'All Latest Jobs | Gohyred',
  description: 'Browse all latest government jobs.',
};

export const revalidate = 60;

export default async function LatestJobsPage() {
  const { data: items } = await govPublicClient
    .from('job_postings')
    .select('*')
    .ilike('source_hash', 'Latest Job-%')
    .order('created_at', { ascending: false });

  return (
    <div className="min-h-screen bg-background pb-20">
      <div className="bg-primary/5 py-12 border-b border-border/40">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <Link href="/govt-jobs">
            <Button variant="ghost" className="mb-6 -ml-4 text-muted-foreground hover:text-foreground">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Home
            </Button>
          </Link>
          <div className="flex items-center gap-4">
            <div className="bg-violet-500/20 p-3 rounded-2xl">
              <Building2 className="w-8 h-8 text-violet-600 dark:text-violet-400" />
            </div>
            <h1 className="text-3xl md:text-4xl font-extrabold text-foreground">All Latest Jobs</h1>
          </div>
        </div>
      </div>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
          <ul className="divide-y divide-border/50">
            {items?.map((item) => (
              <li key={item.id} className="group">
                <Link href={`/govt-jobs/${item.id}`} className="block p-5 hover:bg-accent/50 transition-colors">
                  <h3 className="text-base font-semibold text-foreground group-hover:text-primary transition-colors">
                    {item.title}
                  </h3>
                </Link>
              </li>
            ))}
          </ul>
          {(!items || items.length === 0) && (
            <p className="p-8 text-center text-muted-foreground">No jobs found.</p>
          )}
        </div>
      </main>
    </div>
  );
}
