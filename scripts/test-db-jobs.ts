import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function run() {
  const { data, error } = await supabase
    .from('job_postings')
    .select('title, application_start, application_end, extracted_json')
    .ilike('title', '%tmb%')
    .limit(3);

  if (error) console.error(error);
  else console.log(JSON.stringify(data, null, 2));
}

run();
