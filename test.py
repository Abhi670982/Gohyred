
from scraper.parsers.freejobalert_parser import FreeJobAlertParser
import json
import requests

with open(r'C:\Users\Thoma\.gemini\antigravity-ide\brain\c4cf132e-56f1-4947-9035-357854dd3be1\.system_generated\steps\46\content.md', encoding='utf-8') as f:
    html = f.read().split('---', 1)[1]

class MockResp:
    status_code = 200
    text = html

requests.get = lambda url, **kwargs: MockResp()

p = FreeJobAlertParser()
d = p.fetch_job_details('test')
print(json.dumps(d, indent=2))

