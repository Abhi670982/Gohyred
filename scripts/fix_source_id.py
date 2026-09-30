import os
from supabase import create_client, Client
from dotenv import load_dotenv

# Load environment variables
load_dotenv(os.path.join(os.path.dirname(__file__), '..', '.env'))

supabase_url = os.environ.get("NEXT_PUBLIC_GOV_SUPABASE_URL")
if supabase_url:
    supabase_url = supabase_url.replace('"', '').replace("'", "")
    
supabase_key = os.environ.get("GOV_SUPABASE_SERVICE_ROLE_KEY")
if supabase_key:
    supabase_key = supabase_key.replace('"', '').replace("'", "")

if not supabase_url or not supabase_key:
    print("Supabase credentials not found in env.")
    exit(1)

supabase: Client = create_client(supabase_url, supabase_key)

# 1. Ensure FreeJobAlert Source exists
org_resp = supabase.table('organizations').select('id').eq('name', 'Gohyred').execute()
org_id = org_resp.data[0]['id']

freejob_src_resp = supabase.table('sources').select('id').eq('name', 'FreeJobAlert Aggregator').execute()
if freejob_src_resp.data:
    freejob_src_id = freejob_src_resp.data[0]['id']
else:
    new_fj_src = supabase.table('sources').insert({
        'name': 'FreeJobAlert Aggregator', 
        'organization_id': org_id, 
        'listing_url': 'https://www.freejobalert.com', 
        'parser_key': 'freejobalert_parser',
        'allowed_domains': ['freejobalert.com']
    }).execute()
    freejob_src_id = new_fj_src.data[0]['id']

# 2. Update all jobs with source_hash starting with 'FreeJobAlert-' to use freejob_src_id
print(f"Updating jobs to use FreeJobAlert Source ID: {freejob_src_id}")
response = supabase.table('job_postings').update({'source_id': freejob_src_id}).ilike('source_hash', 'FreeJobAlert-%').execute()
print(f"Update completed. Updated rows.")

