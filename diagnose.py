import os, json
from dotenv import load_dotenv
from supabase import create_client

load_dotenv('.env')
sb = create_client(os.environ['NEXT_PUBLIC_GOV_SUPABASE_URL'], os.environ['GOV_SUPABASE_SERVICE_ROLE_KEY'])

# Problem 1: Apply URL == Notification URL (both pointing to PDF)
print('=== PROBLEM 1: Apply URL = Notification URL (PDF) ===')
resp = sb.table('job_postings').select('title, apply_url, notification_url').ilike('source_hash', 'FreeJobAlert-%').not_.is_('apply_url', 'null').not_.is_('notification_url', 'null').limit(300).execute()
count1 = 0
for r in resp.data:
    au = r['apply_url'] or ''
    nu = r['notification_url'] or ''
    if au == nu or '.pdf' in au.lower():
        count1 += 1
        if count1 <= 3:
            t = r['title'][:50]
            print(f'BAD: {t}')
            print(f'  apply_url: {au[:80]}')
            print(f'  notif_url: {nu[:80]}')
print(f'Total bad apply_url jobs: {count1}')

print()
# Problem 2: Jobs with no last date
print('=== PROBLEM 2: No Last Date in dates ===')
resp2 = sb.table('job_postings').select('title, extracted_json').ilike('source_hash', 'FreeJobAlert-%').limit(50).execute()
no_last = 0
for r in resp2.data:
    ej = r['extracted_json']
    if isinstance(ej, str):
        try: ej = json.loads(ej)
        except: ej = {}
    dates = ej.get('dates') or []
    has_last = any('last date' in (d or '').lower() or 'closing date' in (d or '').lower() for d in dates)
    if not has_last and dates:
        no_last += 1
        if no_last <= 3:
            title = r['title'][:55]
            print(f'NO LAST DATE: {title}')
            print(f'  Dates: {dates}')

print()
# Problem 3: Age/years showing in dates list
print('=== PROBLEM 3: Age info in dates ===')
for r in resp2.data:
    ej = r['extracted_json']
    if isinstance(ej, str):
        try: ej = json.loads(ej)
        except: ej = {}
    dates = ej.get('dates') or []
    for d in dates:
        dl = (d or '').lower()
        if 'age' in dl or ('year' in dl and 'date' not in dl) or 'minimum' in dl:
            title = r['title'][:55]
            print(f'AGE IN DATES: {title}')
            print(f'  Entry: {d}')
            break

print()
# Check a specific job's full data
print('=== SAMPLE JOB FULL DATA ===')
resp3 = sb.table('job_postings').select('title, apply_url, notification_url, extracted_json').ilike('source_hash', 'FreeJobAlert-%').not_.is_('apply_url', 'null').limit(3).execute()
for r in resp3.data:
    ej = r['extracted_json']
    if isinstance(ej, str):
        try: ej = json.loads(ej)
        except: ej = {}
    title = r['title'][:60]
    print(f'Title: {title}')
    print(f'apply_url: {r["apply_url"]}')
    print(f'notif_url: {r["notification_url"]}')
    print(f'dates: {ej.get("dates")}')
    print()
