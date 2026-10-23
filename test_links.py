import requests
from bs4 import BeautifulSoup
from scraper.parsers.freejobalert_parser import FreeJobAlertParser

parser = FreeJobAlertParser()
urls = [
    'https://www.freejobalert.com/bpsc-block-horticulture-officer/1109968/',
    'https://www.freejobalert.com/indian-post-payments-bank-executive-2026/1169871/'
]
for u in urls:
    print('Testing URL:', u)
    resp = requests.get(u, headers=parser.headers)
    soup = BeautifulSoup(resp.text, 'html.parser')
    
    important_links_siblings = parser._get_section_siblings(soup, ['important links'])
    if important_links_siblings:
        links = parser._extract_links_from_siblings(important_links_siblings)
        print('Important Links extracted:')
        for lnk in links:
            print(f"  Label: '{lnk['label']}' | URL: {lnk['url']}")
            label_low = lnk['label'].lower()
            href = lnk['url']
            href_is_pdf = '.pdf' in href.lower()
            if not href_is_pdf:
                if any(kw in label_low for kw in ['apply online', 'direct link to apply', 'apply here', 'apply now', 'registration link', 'login to apply', 'online application']):
                    print(f'    -> Would set APPLY URL: {href}')
    else:
        print('No Important Links section found.')
    print('-'*40)
