import os
from supabase import create_client
from dotenv import load_dotenv
from scraper.parsers.freejobalert_parser import FreeJobAlertParser
import json

load_dotenv('.env')
supabase = create_client(os.environ['NEXT_PUBLIC_GOV_SUPABASE_URL'], os.environ['GOV_SUPABASE_SERVICE_ROLE_KEY'])

# Fetch all FreeJobAlert jobs
response = supabase.table('job_postings').select('id, official_url, source_hash').ilike('source_hash', 'FreeJobAlert-%').order('created_at', desc=True).limit(200).execute()
jobs = response.data

parser = FreeJobAlertParser()
print(f"Re-parsing {len(jobs)} jobs...")

for i, job in enumerate(jobs):
    url = job['official_url']
    print(f"[{i+1}/{len(jobs)}] Parsing {url}")
    details = parser.fetch_job_details(url)
    
    update_data = {
        'extracted_json': json.dumps({
            'vacancy_table': details.get('vacancy_table'),
            'category_table': details.get('category_table'),
            'extra_tables': details.get('extra_tables', []),
            'fee': details.get('fee'),
            'eligibility': details.get('eligibility'),
            'dates': details.get('dates'),
            'important_links': details.get('important_links', []),
            'short_info': details.get('short_info', '')
        }),
        # Note: application_start and application_end are normally parsed in runner.py
        # but we'll leave them alone here to avoid overwriting good data with None
    }
    supabase.table('job_postings').update(update_data).eq('id', job['id']).execute()

print("Done re-parsing recent FreeJobAlert jobs!")
