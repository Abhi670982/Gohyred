import os
from supabase import create_client
from dotenv import load_dotenv
from scraper.parsers.freejobalert_parser import FreeJobAlertParser
import json

load_dotenv('.env')
supabase = create_client(os.environ['NEXT_PUBLIC_GOV_SUPABASE_URL'], os.environ['GOV_SUPABASE_SERVICE_ROLE_KEY'])

response = supabase.table('job_postings').select('id, official_url, source_hash, extracted_json').ilike('source_hash', 'FreeJobAlert-%').order('created_at', desc=True).limit(200).execute()
jobs = response.data

parser = FreeJobAlertParser()
print(f"Re-parsing {len(jobs)} jobs to fix links...")

for i, job in enumerate(jobs):
    url = job['official_url']
    print(f"[{i+1}/{len(jobs)}] Fix links {url}")
    
    ej = job['extracted_json']
    if isinstance(ej, str):
        try:
            ej = json.loads(ej)
        except:
            ej = {}
    
    # Try fetching important links by doing a fresh parse? No, FreeJobAlertParser doesn't extract links into a table anymore!
    # Wait, my new `fetch_job_details` DID NOT extract `important_links`. 
    # BUT wait, the links are ALREADY extracted as apply_url, official_url, notification_url etc by FreeJobAlertParser!
    # The frontend uses `applyUrl`, `officialUrl`, `notificationUrl` natively!
    # Let me check `GovtJobDetailView.tsx`.
