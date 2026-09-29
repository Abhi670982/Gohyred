import sys
import os
import json

sys.path.append(os.path.join(os.path.dirname(__file__), '..'))
from scraper.parsers.freejobalert_parser import FreeJobAlertParser

parser = FreeJobAlertParser()
details = parser.fetch_job_details("https://www.freejobalert.com/articles/tmb-recruitment-2026-apply-online-for-senior-relationship-manager-relationship-manager-posts-3069007")
print(json.dumps(details, indent=2))
