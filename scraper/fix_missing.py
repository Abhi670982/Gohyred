import os
import sys
import logging
from dotenv import load_dotenv
from supabase import create_client, Client
import time

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from parsers.sarkari_parser import SarkariParser
from parsers.freejobalert_parser import FreeJobAlertParser

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(__file__)), '.env'))

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger("FixMissingDetails")

def main():
    supabase_url = os.environ.get("NEXT_PUBLIC_GOV_SUPABASE_URL")
    if supabase_url: supabase_url = supabase_url.strip('"\'')
    supabase_key = os.environ.get("GOV_SUPABASE_SERVICE_ROLE_KEY")
    if supabase_key: supabase_key = supabase_key.strip('"\'')
    
    supabase: Client = create_client(supabase_url, supabase_key)
    
    # Fetch all published jobs
    logger.info("Fetching jobs from Supabase...")
    resp = supabase.table('job_postings').select('id, title, official_url, source_hash, extracted_json').eq('status', 'published').execute()
    jobs = resp.data
    
    sarkari_parser = SarkariParser()
    fja_parser = FreeJobAlertParser()
    
    count = 0
    updated = 0
    for job in jobs:
        count += 1
        ej = job.get('extracted_json')
        if not ej: continue
        if isinstance(ej, str):
            import json
            try:
                ej = json.loads(ej)
            except:
                continue
        
        # Check if missing vital data
        needs_update = False
        if not ej.get('vacancy_table') or len(ej.get('vacancy_table', [])) == 0:
            needs_update = True
        if not ej.get('eligibility') or not ej.get('eligibility', {}).get('items') or len(ej.get('eligibility', {}).get('items', [])) == 0:
            needs_update = True
            
        if not needs_update:
            continue
            
        url = job.get('official_url')
        if not url: continue
        
        source = job.get('source_hash', '')
        
        logger.info(f"Re-scraping: {job['title']}")
        try:
            if 'FreeJobAlert' in source or 'freejobalert.com' in url:
                details = fja_parser.fetch_job_details(url)
            else:
                details = sarkari_parser.fetch_job_details(url)
                
            if details and (details.get('vacancy_table') or details.get('eligibility')):
                # Merge into payload
                payload = {
                    'fee': details.get('fee'),
                    'eligibility': details.get('eligibility'),
                    'extracted_json': {
                        'syllabus_url': ej.get('syllabus_url'),
                        'dates': details.get('dates') or ej.get('dates'),
                        'admit_card_url': ej.get('admit_card_url'),
                        'result_url': ej.get('result_url'),
                        'short_info': details.get('short_info') or ej.get('short_info'),
                        'vacancy_table': details.get('vacancy_table') or ej.get('vacancy_table'),
                        'category_table': details.get('category_table') or ej.get('category_table'),
                        'extra_tables': details.get('extra_tables') or ej.get('extra_tables', []),
                        'important_links': details.get('important_links') or ej.get('important_links', []),
                        'category': ej.get('category')
                    }
                }
                
                # Apply URLs
                if details.get('apply_url'): payload['apply_url'] = details['apply_url']
                if details.get('notification_url'): payload['notification_url'] = details['notification_url']
                
                supabase.table('job_postings').update(payload).eq('id', job['id']).execute()
                updated += 1
                logger.info(f"Updated {job['title']}")
            time.sleep(0.5) # Sleep to avoid rate limiting
        except Exception as e:
            logger.error(f"Failed {job['title']}: {e}")
            
    logger.info(f"Checked {count} jobs. Updated {updated} jobs with missing details.")

if __name__ == '__main__':
    main()
