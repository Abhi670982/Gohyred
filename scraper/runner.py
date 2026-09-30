import logging
import os
import sys
from dotenv import load_dotenv

# Add current dir to path to import parsers
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from parsers.sarkari_parser import SarkariParser
from parsers.freejobalert_parser import FreeJobAlertParser
from supabase import create_client, Client

# Load environment variables
load_dotenv(os.path.join(os.path.dirname(__file__), '..', '.env'))

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger("GovScraperRunner")

def run_all_sources():
    logger.info("Starting Government Jobs Scraper Run")
    
    supabase_url = os.environ.get("NEXT_PUBLIC_GOV_SUPABASE_URL")
    if supabase_url:
        supabase_url = supabase_url.replace('"', '').replace("'", "")
    
    supabase_key = os.environ.get("GOV_SUPABASE_SERVICE_ROLE_KEY")
    if supabase_key:
        supabase_key = supabase_key.replace('"', '').replace("'", "")
    
    if not supabase_url or not supabase_key:
        logger.error("Supabase credentials not found in env. DB sync will fail.")
        return
        
    try:
        supabase: Client = create_client(supabase_url, supabase_key)
        
        # Ensure generic org and source exist
        org_resp = supabase.table('organizations').select('id').eq('name', 'Gohyred').execute()
        if org_resp.data:
            org_id = org_resp.data[0]['id']
        else:
            new_org = supabase.table('organizations').insert({'name': 'Gohyred', 'short_name': 'Gohyred', 'type': 'other'}).execute()
            org_id = new_org.data[0]['id']
            
        src_resp = supabase.table('sources').select('id').eq('name', 'SarkariResult Aggregator').execute()
        if src_resp.data:
            sarkari_src_id = src_resp.data[0]['id']
        else:
            new_src = supabase.table('sources').insert({
                'name': 'SarkariResult Aggregator', 
                'organization_id': org_id, 
                'listing_url': 'https://www.sarkariresult.com', 
                'parser_key': 'sarkari_parser',
                'allowed_domains': ['sarkariresult.com']
            }).execute()
            sarkari_src_id = new_src.data[0]['id']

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

        # Fetch existing hashes to skip redundant scraping
        existing_hashes = set()
        try:
            resp = supabase.table('job_postings').select('source_hash').execute()
            if resp.data:
                existing_hashes = {row['source_hash'] for row in resp.data if row.get('source_hash')}
        except Exception as e:
            logger.error(f"Error fetching existing hashes: {e}")

        parser = SarkariParser()
        jobs = parser.parse_jobs(existing_hashes)
        
        try:
            freejob_parser = FreeJobAlertParser()
            freejob_jobs = freejob_parser.parse_jobs(existing_hashes)
            jobs.extend(freejob_jobs)
        except Exception as e:
            logger.error(f"Error fetching from FreeJobAlert: {e}")
        
        new_jobs_count = 0
        updated_jobs_count = 0
        for job in jobs:
            payload = {
                'title': job['title'],
                'official_url': job.get('official_url') or '',
                'apply_url': job.get('apply_url'),
                'notification_url': job.get('notification_url'),
                'fee': job.get('fee'),
                'eligibility': job.get('eligibility'),
                'extracted_json': {
                    'syllabus_url': job.get('syllabus_url'),
                    'dates': job.get('dates'),
                    'admit_card_url': job.get('admit_card_url'),
                    'result_url': job.get('result_url'),
                    'short_info': job.get('short_info'),
                    'vacancy_table': job.get('vacancy_table'),
                    'category_table': job.get('category_table'),
                    'extra_tables': job.get('extra_tables', []),
                    'important_links': job.get('important_links', []),
                    'category': job.get('category')
                },
                'status': 'published',
                'auto_published': True
            }
            
            # Skip jobs without an apply_url (offline/PDF only jobs)
            if not job.get('apply_url'):
                logger.info(f"Skipping job as it has no apply_url: {job['title']}")
                continue
            
            # Check if job already exists by source_hash
            existing = supabase.table('job_postings').select('id').eq('source_hash', job['source_hash']).execute()
            if not existing.data:
                # Insert
                import re
                slug_base = re.sub(r'[^a-z0-9]+', '-', job['title'].lower()).strip('-')
                # Generate unique slug
                import time
                slug = f"{slug_base}-{int(time.time()*1000)}"
                
                current_src_id = freejob_src_id if job['source_hash'].startswith('FreeJobAlert-') else sarkari_src_id

                payload.update({
                    'organization_id': org_id,
                    'source_id': current_src_id,
                    'slug': slug,
                    'source_hash': job['source_hash']
                })
                supabase.table('job_postings').insert(payload).execute()
                new_jobs_count += 1
            else:
                # Update existing
                supabase.table('job_postings').update(payload).eq('source_hash', job['source_hash']).execute()
                updated_jobs_count += 1

        # ─── AUTO-DELETE EXPIRED JOBS ────────────────────────────────────────────
        # Permanently delete jobs whose effective last date has passed.
        # Rule: Extended date > Regular last date (as the effective deadline).
        logger.info("Starting expired jobs cleanup...")
        _delete_expired_jobs(supabase)

        logger.info(f"Scraper Run Completed. Added {new_jobs_count} new jobs. Updated {updated_jobs_count} existing jobs.")
            
    except Exception as e:
        logger.error(f"Error connecting to Supabase: {e}")


# ─────────────────────────────────────────────────────────────────────────────
# EXPIRED JOB DELETION HELPERS
# ─────────────────────────────────────────────────────────────────────────────

import re
import datetime
import json

# Extended/late fee keywords — if a date entry has any of these it's an extended last date
EXTENDED_KEYWORDS = [
    'extended', 'extend', 'with late fee', 'with late fees', 'late fee',
    'phase ii', 'phase 2', 're-open', 'reopen'
]

# Last date keywords — these entries carry the actual deadline
LAST_DATE_KEYWORDS = [
    'last date for apply', 'last date to apply', 'last date for registration',
    'last date online', 'closing date', 'end date', 'last date with late',
    'last date for receipt', 'last date of receipt', 'last date',
]

# Skip these — they are NOT application deadlines
SKIP_KEYWORDS = [
    'correction', 'hard copy', 'modify', 'admit', 'result', 'answer key', 're-exam',
    'exam date', 'interview', 'walk-in', 'walkin', 'document verification',
    'reporting', 'notification date',
]


def _parse_date_from_string(text: str) -> datetime.date | None:
    """
    Try to extract a date from a string like:
      '04-09-2026', '04/09/2026', '4 September 2026', 'September 04, 2026'
    Returns a datetime.date or None.
    """
    text = text.strip()

    # DD-MM-YYYY or DD/MM/YYYY
    m = re.search(r'(\d{1,2})[-/](\d{1,2})[-/](\d{4})', text)
    if m:
        try:
            return datetime.date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
        except ValueError:
            pass

    # YYYY-MM-DD (ISO)
    m = re.search(r'(\d{4})[-/](\d{2})[-/](\d{2})', text)
    if m:
        try:
            return datetime.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            pass

    # "04 September 2026" or "September 04, 2026" or "4 Sept 2026"
    MONTHS = {
        'jan': 1, 'feb': 2, 'mar': 3, 'apr': 4, 'may': 5, 'jun': 6,
        'jul': 7, 'aug': 8, 'sep': 9, 'oct': 10, 'nov': 11, 'dec': 12
    }
    m = re.search(
        r'(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})|([A-Za-z]{3,9})\s+(\d{1,2})[,\s]+(\d{4})',
        text
    )
    if m:
        try:
            if m.group(1):
                day, mon_str, year = int(m.group(1)), m.group(2)[:3].lower(), int(m.group(3))
            else:
                mon_str, day, year = m.group(4)[:3].lower(), int(m.group(5)), int(m.group(6))
            month = MONTHS.get(mon_str)
            if month:
                return datetime.date(year, month, day)
        except (ValueError, TypeError):
            pass

    return None


def _extract_effective_last_date(dates_list: list) -> datetime.date | None:
    """
    From a list of date strings (from extracted_json['dates']),
    find the effective application deadline:
      - If an extended date exists → that is the deadline
      - Otherwise → the regular last date
    Returns a datetime.date or None if no last date found.
    """
    regular_last: datetime.date | None = None
    extended_last: datetime.date | None = None

    for item in dates_list:
        if not isinstance(item, str):
            continue
        lower = item.lower()

        # Skip non-application-deadline entries
        if any(sk in lower for sk in SKIP_KEYWORDS):
            continue

        # Is this a last date entry?
        is_last = any(kw in lower for kw in LAST_DATE_KEYWORDS)
        if not is_last:
            continue

        # Is it extended/late fee?
        is_extended = any(ek in lower for ek in EXTENDED_KEYWORDS)

        # Extract the date value from the string
        # Format: "Last Date : 30-09-2026" — take everything after the last colon/dash
        parts = re.split(r':\s*', item)
        date_part = parts[-1].strip() if len(parts) > 1 else item
        parsed = _parse_date_from_string(date_part)
        if not parsed:
            # Try parsing from the full string
            parsed = _parse_date_from_string(item)

        if parsed:
            if is_extended:
                if extended_last is None or parsed > extended_last:
                    extended_last = parsed
            else:
                if regular_last is None or parsed > regular_last:
                    regular_last = parsed

    # Extended date takes priority if it is >= regular last date
    if extended_last and regular_last:
        return extended_last if extended_last >= regular_last else regular_last
    return extended_last or regular_last


def _delete_expired_jobs(supabase):
    """
    Fetch all job postings, compute their effective last date,
    and permanently delete those where last date < today (IST).
    Uses a 1-day grace period to avoid timezone edge cases.
    """
    today = datetime.date.today()  # server date
    grace = datetime.timedelta(days=1)  # 1-day grace to avoid timezone issues
    cutoff = today - grace  # delete only if deadline was strictly before yesterday

    deleted_count = 0
    checked = 0

    try:
        # Fetch in pages of 500
        page = 0
        page_size = 500
        ids_to_delete = []

        while True:
            resp = supabase.table('job_postings') \
                .select('id, title, extracted_json') \
                .range(page * page_size, (page + 1) * page_size - 1) \
                .execute()

            if not resp.data:
                break

            for row in resp.data:
                checked += 1
                ej = row.get('extracted_json')
                if isinstance(ej, str):
                    try:
                        ej = json.loads(ej)
                    except Exception:
                        ej = {}
                if not isinstance(ej, dict):
                    continue

                dates_list = ej.get('dates')
                if not dates_list or not isinstance(dates_list, list):
                    continue

                effective_last = _extract_effective_last_date(dates_list)
                if effective_last and effective_last < cutoff:
                    ids_to_delete.append(row['id'])
                    logger.debug(
                        f"Marking for deletion: [{effective_last}] {row['title'][:60]}"
                    )

            if len(resp.data) < page_size:
                break
            page += 1

        # Delete in batches of 100
        batch_size = 100
        for i in range(0, len(ids_to_delete), batch_size):
            batch = ids_to_delete[i:i + batch_size]
            supabase.table('job_postings').delete().in_('id', batch).execute()
            deleted_count += len(batch)

        logger.info(
            f"Expired jobs cleanup: checked {checked}, deleted {deleted_count} expired jobs."
        )

    except Exception as e:
        logger.error(f"Error during expired jobs cleanup: {e}")


if __name__ == "__main__":
    run_all_sources()

