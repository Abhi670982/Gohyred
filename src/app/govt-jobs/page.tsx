import { Metadata } from 'next';
import { Zap, Building2 } from 'lucide-react';
import { createClient } from '@supabase/supabase-js';
import { GovtJobsClient } from './jobs-client';
import { 
  extractGovtJobDates, 
  isGovtJobExpired, 
  getGovtJobApplyUrl, 
  getGovtJobNotificationUrl, 
  getGovtJobOfficialUrl,
  getGovtJobOrganization,
  sanitizeGovData,
  enrichGovtJob
} from '@/lib/govt-jobs-utils';
import { getRedisClient } from '@/lib/redis';

import { cookies } from 'next/headers';
import { GovtJobsLang } from '@/lib/govt-jobs-i18n';

export const metadata: Metadata = {
  title: 'Government Jobs | Gohyred',
  description: 'Find verified government job opportunities, admit cards, and admissions from official sources.',
};

export const revalidate = 60; // Cache pre-rendered page for 60 seconds

const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || '';
const supabaseServiceKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseServiceKey);

const SSR_CACHE_KEY = 'govt_jobs:public:v14:ssr_initial_jobs';
const MEMORY_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes in-memory
let ssrMemoryCache: { timestamp: number; latestJobs: any[]; admissions: any[] } | null = null;

export default async function GovtJobsPage() {
  const cookieStore = await cookies();
  const cookieLang = cookieStore.get('govt_jobs_lang')?.value;
  const initialLang: GovtJobsLang = (cookieLang === 'hi' || cookieLang === 'en') ? (cookieLang as GovtJobsLang) : 'en';

  let initialLatestJobs: any[] = [];
  let initialAdmissions: any[] = [];

  // 1. Check server in-memory cache first (0 DB hits, 0 network)
  if (ssrMemoryCache && Date.now() - ssrMemoryCache.timestamp < MEMORY_CACHE_TTL_MS) {
    initialLatestJobs = ssrMemoryCache.latestJobs;
    initialAdmissions = ssrMemoryCache.admissions;
  } else {
    // 2. Check Redis Cache (0 DB hits, shared across serverless instances)
    const redis = getRedisClient();
    let redisFound = false;

    if (redis) {
      try {
        const cached = await redis.get(SSR_CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && Array.isArray(parsed.latestJobs)) {
            initialLatestJobs = parsed.latestJobs;
            initialAdmissions = parsed.admissions || [];
            ssrMemoryCache = {
              timestamp: Date.now(),
              latestJobs: initialLatestJobs,
              admissions: initialAdmissions,
            };
            redisFound = true;
          }
        }
      } catch (redisErr) {
        console.warn('Redis read failed for GovtJobsPage SSR cache', redisErr);
      }
    }

    // 3. Fallback to Supabase ONLY if not in cache (called at most once per day across users)
    if (!redisFound && supabaseUrl) {
      try {
        const { data: jobs } = await supabase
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
          .limit(1500);

        initialLatestJobs = (jobs || [])
          .filter((j: any) => {
            const cat = j.extracted_json?.category?.toLowerCase() || '';
            const srcName = j.sources?.name?.toLowerCase() || '';
            return !cat.includes('admission') && !srcName.includes('admission');
          })
          .map(enrichGovtJob);

        initialAdmissions = (jobs || [])
          .filter((j: any) => {
            const cat = j.extracted_json?.category?.toLowerCase() || '';
            const srcName = j.sources?.name?.toLowerCase() || '';
            return cat.includes('admission') || srcName.includes('admission');
          })
          .map(enrichGovtJob);

        // Store in memory cache
        ssrMemoryCache = {
          timestamp: Date.now(),
          latestJobs: initialLatestJobs,
          admissions: initialAdmissions,
        };

        // Store in Redis with 24 hours TTL (86400s)
        if (redis) {
          try {
            await redis.set(
              SSR_CACHE_KEY,
              JSON.stringify({ latestJobs: initialLatestJobs, admissions: initialAdmissions }),
              'EX',
              86400
            );
          } catch (redisErr) {
            console.warn('Redis write failed for GovtJobsPage SSR cache', redisErr);
          }
        }
      } catch (e) {
        console.error('Failed to pre-fetch govt jobs on server', e);
      }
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
            initialLang={initialLang}
          />
        )}
      </main>
    </div>
  );
}
