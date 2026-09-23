import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { extractGovtJobDates, parseGovtDate } from '../src/lib/govt-jobs-utils';

dotenv.config();

const url = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || '';
const serviceKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY || '';

const supabase = createClient(url, serviceKey);

async function syncApplicationEnd() {
  console.log('Syncing application_end in database with extended last dates...');
  const { data: jobs, error } = await supabase
    .from('job_postings')
    .select('id, title, application_start, application_end, extracted_json')
    .eq('status', 'published');

  if (error || !jobs) {
    console.error('Failed to fetch jobs:', error);
    process.exit(1);
  }

  let updatedCount = 0;

  for (const j of jobs) {
    const dates = extractGovtJobDates(j);
    if (dates.lastDate) {
      const parsed = parseGovtDate(dates.lastDate);
      if (parsed) {
        const correctEnd = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
        if (j.application_end !== correctEnd) {
          console.log(`Updating "${j.title}": ${j.application_end || 'null'} -> ${correctEnd} (isExtended: ${dates.isExtended})`);
          await supabase
            .from('job_postings')
            .update({ application_end: correctEnd })
            .eq('id', j.id);
          updatedCount++;
        }
      }
    }
  }

  console.log(`Synced application_end for ${updatedCount} jobs in Supabase!`);
}

syncApplicationEnd().catch(console.error);
