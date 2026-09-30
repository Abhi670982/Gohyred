import os
from supabase import create_client, Client
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), '..', '.env'))
supabase_url = os.environ.get("NEXT_PUBLIC_GOV_SUPABASE_URL")
if supabase_url: supabase_url = supabase_url.replace('"', '').replace("'", "")
supabase_key = os.environ.get("GOV_SUPABASE_SERVICE_ROLE_KEY")
if supabase_key: supabase_key = supabase_key.replace('"', '').replace("'", "")

if not supabase_url or not supabase_key:
    print("Supabase credentials not found in env.")
    exit(1)

supabase: Client = create_client(supabase_url, supabase_key)

print("Fetching FreeJobAlert jobs...")
resp = supabase.table('job_postings').select('id, source_hash, extracted_json').ilike('source_hash', 'FreeJobAlert-%').execute()
jobs = resp.data

updated_count = 0
for job in jobs:
    if job.get('extracted_json'):
        ext = job['extracted_json']
        if ext.get('important_links') and len(ext['important_links']) > 0:
            ext['important_links'] = []
            supabase.table('job_postings').update({'extracted_json': ext}).eq('id', job['id']).execute()
            updated_count += 1

print(f"Update completed. Cleared important_links for {updated_count} jobs.")
