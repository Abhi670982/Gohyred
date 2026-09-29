import json
import logging
logging.basicConfig(level=logging.INFO)
from scraper.parsers.freejobalert_parser import FreeJobAlertParser

parser = FreeJobAlertParser()
data = parser.fetch_job_details("https://www.freejobalert.com/articles/sbi-sco-recruitment-2026-apply-online-for-207-specialist-cadre-officers-posts-3066174")
print(json.dumps(data, indent=2))
