import re
from scraper.parsers.freejobalert_parser import FreeJobAlertParser

parser = FreeJobAlertParser()
html = parser.fetch_home_page()
links = re.findall(r'href="(https://www.freejobalert.com/[^"]+)"', html)
working_link = None
for link in links:
    if 'freejobalert.com' in link and link.count('/') > 3 and 'feed' not in link and 'category' not in link and 'tag' not in link:
        working_link = link
        break

print('Testing:', working_link)
if working_link:
    res = parser.fetch_job_details(working_link)
    print('Vacancy Table:', len(res['vacancy_table']))
    print('Eligibility:', res['eligibility'])
    print('Extra Tables:', len(res['extra_tables']))
