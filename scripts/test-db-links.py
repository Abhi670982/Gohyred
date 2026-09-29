import os
from supabase import create_client
from dotenv import load_dotenv

load_dotenv()
url = os.environ.get("NEXT_PUBLIC_GOV_SUPABASE_URL") or "https://owcruligtrkypwolpsgm.supabase.co"
key = os.environ.get("GOV_SUPABASE_SERVICE_ROLE_KEY") or os.environ.get("NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY")
supabase = create_client(url, key)

res = supabase.table("job_postings").select("title, sources(name)").limit(10).order("created_at", desc=True).execute()
for r in res.data:
    print(f"TITLE: {r['title']} | SOURCE: {r['sources']['name']}")
