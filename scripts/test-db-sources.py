import os
from supabase import create_client
from dotenv import load_dotenv

load_dotenv()
url = os.environ.get("NEXT_PUBLIC_GOV_SUPABASE_URL") or "https://owcruligtrkypwolpsgm.supabase.co"
key = os.environ.get("GOV_SUPABASE_SERVICE_ROLE_KEY") or os.environ.get("NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY")
supabase = create_client(url, key)

res = supabase.table("sources").select("*").execute()
for r in res.data:
    print(r['name'])
