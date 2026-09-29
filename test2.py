import requests
from bs4 import BeautifulSoup
from scraper.parsers.freejobalert_parser import FreeJobAlertParser

parser = FreeJobAlertParser()
resp = requests.get('https://www.freejobalert.com/articles/aniims-medical-superintendent-recruitment-2026-apply-online-3067677', headers=parser.headers)
soup = BeautifulSoup(resp.text, 'html.parser')
links = parser._get_section_siblings(soup, ['important links'])
if links:
    print('Important Links section found.')
    for lnk in parser._extract_links_from_siblings(links):
        print(f"Label: '{lnk['label']}' | URL: {lnk['url']}")
else:
    print('No Important Links section found.')
