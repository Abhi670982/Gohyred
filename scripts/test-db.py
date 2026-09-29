import os
from dotenv import load_dotenv
from supabase import create_client

load_dotenv('.env')

supabase = create_client(os.environ.get('NEXT_PUBLIC_GOV_SUPABASE_URL'), os.environ.get('NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY'))
resp = supabase.table('job_postings').select('title, extracted_json').order('created_at', desc=True).limit(10).execute()
for job in resp.data:
    print("-----")
    print(job['title'])
    print("dates:", job.get('extracted_json', {}).get('dates'))
