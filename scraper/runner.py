import logging
import os
import sys
from dotenv import load_dotenv

# Add current dir to path to import parsers
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from parsers.sarkari_parser import SarkariParser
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
            
        src_resp = supabase.table('sources').select('id').eq('name', 'Aggregator').execute()
        if src_resp.data:
            src_id = src_resp.data[0]['id']
        else:
            new_src = supabase.table('sources').insert({
                'name': 'SarkariResult Aggregator', 
                'organization_id': org_id, 
                'listing_url': 'https://www.sarkariresult.com', 
                'parser_key': 'sarkari_parser',
                'allowed_domains': ['sarkariresult.com']
            }).execute()
            src_id = new_src.data[0]['id']

        parser = SarkariParser()
        jobs = parser.parse_jobs()
        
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
                    'category_table': job.get('category_table')
                },
                'status': 'published',
                'auto_published': True
            }
            
            # Check if job already exists by source_hash
            existing = supabase.table('job_postings').select('id').eq('source_hash', job['source_hash']).execute()
            if not existing.data:
                # Insert
                import re
                slug_base = re.sub(r'[^a-z0-9]+', '-', job['title'].lower()).strip('-')
                # Generate unique slug
                import time
                slug = f"{slug_base}-{int(time.time()*1000)}"
                
                payload.update({
                    'organization_id': org_id,
                    'source_id': src_id,
                    'slug': slug,
                    'source_hash': job['source_hash']
                })
                supabase.table('job_postings').insert(payload).execute()
                new_jobs_count += 1
            else:
                # Update existing
                supabase.table('job_postings').update(payload).eq('source_hash', job['source_hash']).execute()
                updated_jobs_count += 1

        # Auto-delete Results and Admit Cards older than 30 days
        import datetime
        thirty_days_ago = (datetime.datetime.utcnow() - datetime.timedelta(days=30)).isoformat()
        try:
            supabase.table('job_postings').delete().ilike('source_hash', 'Result-%').lt('created_at', thirty_days_ago).execute()
            supabase.table('job_postings').delete().ilike('source_hash', 'Admit Card-%').lt('created_at', thirty_days_ago).execute()
            logger.info("Cleaned up Results and Admit Cards older than 30 days.")
        except Exception as cleanup_err:
            logger.warning(f"Error during 30-day cleanup: {cleanup_err}")

        logger.info(f"Scraper Run Completed. Added {new_jobs_count} new jobs. Updated {updated_jobs_count} existing jobs.")
            
    except Exception as e:
        logger.error(f"Error connecting to Supabase: {e}")

if __name__ == "__main__":
    run_all_sources()
