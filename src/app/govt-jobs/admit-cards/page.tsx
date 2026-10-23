import { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { ArrowLeft, FileText } from 'lucide-react';
import { govPublicClient } from '@/lib/supabase-gov/public';
import { getOrSetCache } from '@/lib/server-cache';

export const metadata: Metadata = {
  title: 'Download Admit Cards | Govt Job Hall Tickets | Gohyred',
  description: 'Download the latest admit cards and hall tickets for all government job exams and admissions in India.',
  keywords: 'admit card, hall ticket, government job admit card, sarkari naukri admit card, upsc admit card, ssc admit card',
  alternates: {
    canonical: 'https://www.gohyred.com/govt-jobs/admit-cards',
  },
};

export const revalidate = 1800;

export default async function AdmitCardsPage() {
  const items = await getOrSetCache<any[]>('govt_jobs:admit_cards:v3', 3600, async () => {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { data } = await govPublicClient
      .from('job_postings')
      .select('id, title, slug, created_at')
      .ilike('source_hash', 'Admit Card-%')
      .gte('created_at', thirtyDaysAgo)
      .order('created_at', { ascending: false });

    return data || [];
  });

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
            <div className="bg-blue-500/20 p-3 rounded-2xl">
              <FileText className="w-8 h-8 text-blue-600 dark:text-blue-400" />
            </div>
            <h1 className="text-3xl md:text-4xl font-extrabold text-foreground">All Admit Cards</h1>
          </div>
        </div>
      </div>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
          <ul className="divide-y divide-border/50">
            {items?.map((item) => (
              <li key={item.id} className="group">
                <Link href={`/govt-jobs/${item.slug || item.id}`} className="block p-5 hover:bg-accent/50 transition-colors">
                  <h3 className="text-base font-semibold text-foreground group-hover:text-primary transition-colors">
                    {item.title}
                  </h3>
                </Link>
              </li>
            ))}
          </ul>
          {(!items || items.length === 0) && (
            <p className="p-8 text-center text-muted-foreground">No admit cards found.</p>
          )}
        </div>
      </main>
    </div>
  );
}
