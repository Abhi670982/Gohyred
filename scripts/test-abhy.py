import sys
import os
import json

sys.path.append(os.path.join(os.path.dirname(__file__), '..'))
from scraper.parsers.freejobalert_parser import FreeJobAlertParser

parser = FreeJobAlertParser()
details = parser.fetch_job_details("https://www.freejobalert.com/abhyudaya-bank-various-posts/1083437/")
print(json.dumps(details, indent=2))
