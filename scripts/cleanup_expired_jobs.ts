import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { extractGovtJobDates, isGovtJobExpired } from '../src/lib/govt-jobs-utils';
import { getRedisClient } from '../src/lib/redis';

dotenv.config();

const url = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || '';
const serviceKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY || '';

const supabase = createClient(url, serviceKey);

async function cleanExpired() {
  console.log('Fetching all published jobs to detect expired postings...');
  const { data: jobs, error } = await supabase
    .from('job_postings')
    .select('id, title, application_start, application_end, extracted_json, sources(name)')
    .eq('status', 'published');

  if (error) {
    console.error('Failed to fetch jobs:', error);
    process.exit(1);
  }

  console.log(`Total published jobs found: ${jobs.length}`);

  const expired = jobs.filter((j: any) => isGovtJobExpired(j));
  console.log(`Expired jobs detected: ${expired.length}`);

  expired.forEach((j: any) => {
    const dates = extractGovtJobDates(j);
    console.log(` - [${j.sources?.name || 'Unknown'}] ${j.title} (Last: ${dates.lastDate || j.application_end})`);
  });

  if (expired.length > 0) {
    const expiredIds = expired.map((j: any) => j.id);
    for (let i = 0; i < expiredIds.length; i += 50) {
      const batch = expiredIds.slice(i, i + 50);
      const { error: delError } = await supabase
        .from('job_postings')
        .delete()
        .in('id', batch);

      if (delError) {
        console.error('Error deleting batch:', delError);
      } else {
        console.log(`Deleted batch of ${batch.length} expired jobs.`);
      }
    }
  }

  // 30-Day Retention Cleanup for Results and Admit Cards
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  console.log(`Cleaning up Results and Admit Cards older than 30 days (before ${thirtyDaysAgo})...`);

  const { data: delResults, error: resDelErr } = await supabase
    .from('job_postings')
    .delete()
    .ilike('source_hash', 'Result-%')
    .lt('created_at', thirtyDaysAgo)
    .select('id');

  if (resDelErr) {
    console.error('Error cleaning Results:', resDelErr);
  } else if (delResults) {
    console.log(`Deleted ${delResults.length} Results older than 30 days.`);
  }

  const { data: delAdmits, error: admDelErr } = await supabase
    .from('job_postings')
    .delete()
    .ilike('source_hash', 'Admit Card-%')
    .lt('created_at', thirtyDaysAgo)
    .select('id');

  if (admDelErr) {
    console.error('Error cleaning Admit Cards:', admDelErr);
  } else if (delAdmits) {
    console.log(`Deleted ${delAdmits.length} Admit Cards older than 30 days.`);
  }

  // Clear Redis Cache
  const redis = getRedisClient();
  if (redis) {
    try {
      const keys = await redis.keys('govt_jobs:public:*');
      if (keys && keys.length > 0) {
        await redis.del(...keys);
        console.log(`Cleared ${keys.length} govt_jobs Redis cache keys.`);
      }
    } catch (e) {
      console.warn('Redis clear failed:', e);
    }
  }

  console.log('Expired jobs cleanup complete!');
}

cleanExpired().catch(console.error);
