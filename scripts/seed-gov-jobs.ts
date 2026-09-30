import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL?.replace(/['"]/g, '');
const supabaseServiceKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY?.replace(/['"]/g, '');

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('Missing Supabase credentials in .env');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);

async function main() {
  console.log('Seeding Government Jobs Database...');

  // 1. Create an Organization
  const { data: org, error: orgError } = await supabase
    .from('organizations')
    .insert([
      {
        name: 'Staff Selection Commission',
        short_name: 'SSC',
        website: 'https://ssc.nic.in',
        type: 'central'
      }
    ])
    .select()
    .single();

  if (orgError) {
    console.error('Error creating organization:', orgError);
    return;
  }
  console.log('Created organization:', org.name);

  // 2. Create a Source
  const { data: source, error: sourceError } = await supabase
    .from('sources')
    .insert([
      {
        name: 'SSC Official Website',
        organization_id: org.id,
        listing_url: 'https://ssc.nic.in',
        parser_key: 'ssc_parser',
        allowed_domains: ['ssc.nic.in']
      }
    ])
    .select()
    .single();

  if (sourceError) {
    console.error('Error creating source:', sourceError);
    return;
  }
  console.log('Created source:', source.name);

  // 3. Create Job Postings (Sample Jobs)
  const sampleJobs = [
    {
      organization_id: org.id,
      source_id: source.id,
      title: 'SSC CGL 2024 Tier 1 Result',
      slug: 'ssc-cgl-2024-tier-1-result',
      total_vacancies: 7500,
      official_url: 'https://ssc.nic.in',
      status: 'published',
      source_hash: 'hash-ssc-cgl-result',
      auto_published: true
    },
    {
      organization_id: org.id,
      source_id: source.id,
      title: 'SSC CHSL 2024 Admit Card',
      slug: 'ssc-chsl-2024-admit-card',
      total_vacancies: 4500,
      official_url: 'https://ssc.nic.in',
      status: 'published',
      source_hash: 'hash-ssc-chsl-admit-card',
      auto_published: true
    },
    {
      organization_id: org.id,
      source_id: source.id,
      title: 'SSC MTS Recruitment 2024 Apply Online',
      slug: 'ssc-mts-2024-recruitment',
      total_vacancies: 8000,
      application_start: '2024-06-27',
      application_end: '2024-07-31',
      official_url: 'https://ssc.nic.in',
      status: 'published',
      source_hash: 'hash-ssc-mts-apply',
      auto_published: true
    }
  ];

  const { error: jobsError } = await supabase
    .from('job_postings')
    .insert(sampleJobs);

  if (jobsError) {
    console.error('Error creating jobs:', jobsError);
    return;
  }
  console.log('Created sample job postings.');
  console.log('Seeding completed successfully!');
}

main().catch(console.error);
