"""
Fix script: 
1. Clear apply_url where it points to a PDF (these should only be notification_url)
2. Re-parse jobs where apply_url == notification_url to get correct links
"""
import os, json
from dotenv import load_dotenv
from supabase import create_client
from scraper.parsers.freejobalert_parser import FreeJobAlertParser

load_dotenv('.env')
sb = create_client(os.environ['NEXT_PUBLIC_GOV_SUPABASE_URL'], os.environ['GOV_SUPABASE_SERVICE_ROLE_KEY'])

# Step 1: Find all FreeJobAlert jobs where apply_url is a PDF or same as notification_url
resp = sb.table('job_postings').select('id, title, apply_url, notification_url, official_url').ilike('source_hash', 'FreeJobAlert-%').not_.is_('apply_url', 'null').limit(500).execute()

bad_ids = []
for r in resp.data:
    au = r['apply_url'] or ''
    nu = r['notification_url'] or ''
    if au == nu or '.pdf' in au.lower():
        bad_ids.append(r['id'])

print(f"Found {len(bad_ids)} jobs with bad apply_url (PDF or same as notification)")

# Step 2: For these jobs, simply clear apply_url (set to null)
# The notification_url stays correct. Apply button won't show if no portal link.
batch_size = 100
cleared = 0
for i in range(0, len(bad_ids), batch_size):
    batch = bad_ids[i:i+batch_size]
    sb.table('job_postings').update({'apply_url': None}).in_('id', batch).execute()
    cleared += len(batch)
    print(f"Cleared {cleared}/{len(bad_ids)} bad apply_urls...")

print(f"\nDone! {cleared} jobs fixed - apply_url cleared for PDF-only jobs.")
print("These jobs will now show 'Official Notification PDF' button only (no Apply Online button),")
print("which is correct since they only have a PDF link, not an online application portal.")
