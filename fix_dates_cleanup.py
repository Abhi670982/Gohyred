"""
Fix: Clean up dates lists that contain non-date sentences (eligibility text, fee text etc.)
A proper date entry should contain at least one digit and be related to a date event.
"""
import os, json, re
from dotenv import load_dotenv
from supabase import create_client

load_dotenv('.env')
sb = create_client(os.environ['NEXT_PUBLIC_GOV_SUPABASE_URL'], os.environ['GOV_SUPABASE_SERVICE_ROLE_KEY'])

# Keywords that indicate a valid date entry
DATE_EVENT_KEYWORDS = [
    'last date', 'closing date', 'end date', 'start date', 'starting date',
    'begin', 'open', 'notification date', 'walk-in', 'walkin', 'interview date',
    'exam date', 'admit card', 'result date', 'application date', 'registration',
    'extended', 'application dates', 'submission', 'receipt of application',
]

# Patterns that indicate it's a junk entry (not a date)
JUNK_PATTERNS = [
    r'^[A-Z].*\.\s*$',  # Full sentences ending with period
    r'certificate|qualification|degree|diploma|experience|graduate|post graduate',
    r'rupees|rs\.|fee.*paid|payment.*gateway',
    r'engagement.*contractual|employer.*employee|relationship.*manager|banking.*experience',
    r'selection.*based|competency|verification|stage|process',
    r'crucial date for age|reckoning|eligibility reckoning',
]

def is_valid_date_entry(text: str) -> bool:
    if not text or len(text) < 5:
        return False
    lower = text.lower()
    
    # Must have a digit (dates have numbers)
    if not any(c.isdigit() for c in text):
        return False
    
    # Check if it has a date event keyword
    has_keyword = any(kw in lower for kw in DATE_EVENT_KEYWORDS)
    
    # Check if it looks like a junk sentence
    is_junk = any(re.search(pat, lower) for pat in JUNK_PATTERNS)
    
    if is_junk and not has_keyword:
        return False
    
    return True

# Process all jobs
page = 0
page_size = 500
fixed_count = 0
checked = 0

while True:
    resp = sb.table('job_postings').select('id, extracted_json') \
        .range(page * page_size, (page + 1) * page_size - 1) \
        .execute()
    
    if not resp.data:
        break
    
    for row in resp.data:
        checked += 1
        ej = row['extracted_json']
        if isinstance(ej, str):
            try: ej = json.loads(ej)
            except: continue
        if not isinstance(ej, dict):
            continue
        
        dates = ej.get('dates')
        if not dates or not isinstance(dates, list):
            continue
        
        # Filter to only valid date entries
        clean_dates = [d for d in dates if is_valid_date_entry(d)]
        
        # If dates changed, update
        if len(clean_dates) != len(dates):
            ej['dates'] = clean_dates if clean_dates else None
            sb.table('job_postings').update({
                'extracted_json': json.dumps(ej)
            }).eq('id', row['id']).execute()
            fixed_count += 1
    
    if len(resp.data) < page_size:
        break
    page += 1

print(f"Checked {checked} jobs, fixed dates in {fixed_count} jobs.")
