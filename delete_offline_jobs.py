import os
from dotenv import load_dotenv
from supabase import create_client

load_dotenv('.env')
sb = create_client(os.environ['NEXT_PUBLIC_GOV_SUPABASE_URL'], os.environ['GOV_SUPABASE_SERVICE_ROLE_KEY'])

# Delete all jobs where apply_url is null
resp = sb.table('job_postings').delete().is_('apply_url', 'null').execute()
print(f"Deleted {len(resp.data)} offline jobs without apply_url.")
