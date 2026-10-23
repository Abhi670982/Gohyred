import os, json, re, dateparser
from dotenv import load_dotenv
from supabase import create_client

load_dotenv('.env')
sb = create_client(os.environ['NEXT_PUBLIC_GOV_SUPABASE_URL'], os.environ['GOV_SUPABASE_SERVICE_ROLE_KEY'])

def extract_dates(dates_list):
    start_date = None
    last_date = None
    
    start_keywords = ['start', 'opening', 'begin', 'commencement']
    last_keywords = ['last', 'closing', 'end date', 'submission', 'receipt']
    
    for text in dates_list:
        if not text or len(text) < 5: continue
        lower = text.lower()
        
        parts = text.split(':')
        date_val = parts[-1].strip() if len(parts) > 1 else text
        
        parsed = dateparser.parse(date_val, settings={'STRICT_PARSING': False})
        if not parsed: continue
        
        formatted_date = parsed.strftime('%Y-%m-%d')
            
        if any(kw in lower for kw in last_keywords):
            if not last_date: last_date = formatted_date
        elif any(kw in lower for kw in start_keywords):
            if not start_date: start_date = formatted_date
            
    return start_date, last_date

print("Fetching jobs with dates in extracted_json but missing start/last date...")
page = 0
page_size = 500
fixed = 0

while True:
    resp = sb.table('job_postings').select('id, application_start, application_end, extracted_json').range(page * page_size, (page + 1) * page_size - 1).execute()
    if not resp.data: break
    
    for job in resp.data:
        ej = job.get('extracted_json')
        if isinstance(ej, str):
            try: ej = json.loads(ej)
            except: continue
        if not isinstance(ej, dict): continue
        
        dates_list = ej.get('dates')
        if not dates_list or not isinstance(dates_list, list): continue
        
        s, l = extract_dates(dates_list)
        
        update_data = {}
        if s and (not job['application_start'] or s != job['application_start']):
            update_data['application_start'] = s
        if l and (not job['application_end'] or l != job['application_end']):
            update_data['application_end'] = l
            
        if update_data:
            sb.table('job_postings').update(update_data).eq('id', job['id']).execute()
            fixed += 1
            if fixed % 50 == 0:
                print(f"Fixed {fixed} jobs...")
                
    if len(resp.data) < page_size:
        break
    page += 1

print(f"Done! Updated dates for {fixed} jobs.")
