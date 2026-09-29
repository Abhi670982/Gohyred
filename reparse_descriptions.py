import os, json
from dotenv import load_dotenv
from supabase import create_client
from scraper.parsers.freejobalert_parser import FreeJobAlertParser

load_dotenv('.env')
sb = create_client(os.environ['NEXT_PUBLIC_GOV_SUPABASE_URL'], os.environ['GOV_SUPABASE_SERVICE_ROLE_KEY'])

parser = FreeJobAlertParser()

print("Fetching latest FreeJobAlert jobs from DB...")
resp = sb.table('job_postings').select('id, official_url, extracted_json').ilike('source_hash', 'FreeJobAlert-%').order('created_at', desc=True).limit(250).execute()

jobs_to_update = resp.data
print(f"Found {len(jobs_to_update)} jobs to re-parse and fix.")

updated = 0
for job in jobs_to_update:
    url = job['official_url']
    if not url: continue
    
    details = parser.fetch_job_details(url)
    
    # We want to safely update the extracted_json
    ej = job['extracted_json']
    if isinstance(ej, str):
        try: ej = json.loads(ej)
        except: ej = {}
    if not isinstance(ej, dict):
        ej = {}
        
    # Update fields in extracted_json
    ej['vacancy_table'] = details.get('vacancy_table')
    ej['category_table'] = details.get('category_table')
    ej['extra_tables'] = details.get('extra_tables')
    ej['important_links'] = details.get('important_links')
    ej['dates'] = details.get('dates')
    ej['fee'] = details.get('fee')
    ej['eligibility'] = details.get('eligibility')
    
    # Apply URL logic
    apply_url = details.get('apply_url')
    notif_url = details.get('notification_url')
    
    payload = {
        'extracted_json': ej,
        'apply_url': apply_url,
        'notification_url': notif_url,
        'fee': details.get('fee'),
        'eligibility': details.get('eligibility')
    }
    
    sb.table('job_postings').update(payload).eq('id', job['id']).execute()
    updated += 1
    
    if updated % 10 == 0:
        print(f"Updated {updated}/{len(jobs_to_update)} jobs...")

print(f"Done! Successfully re-parsed and updated {updated} jobs with extra_tables and fixed URLs.")
