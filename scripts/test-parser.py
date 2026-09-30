import sys, os
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from scraper.parsers.freejobalert_parser import FreeJobAlertParser

parser = FreeJobAlertParser()
parser.fetch_home_page = lambda: ''
jobs = parser.parse_jobs()
print(f'Found {len(jobs)} jobs.')
for j in jobs[:5]:
    print(f"{j['title']} - {j['official_url']}")
