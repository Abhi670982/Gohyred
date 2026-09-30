import requests
from bs4 import BeautifulSoup
import json

url = "https://www.freejobalert.com/articles/sbi-sco-recruitment-2026-apply-online-for-207-specialist-cadre-officers-posts-3066174"
headers = {'User-Agent': 'Mozilla/5.0'}
resp = requests.get(url, headers=headers)
soup = BeautifulSoup(resp.text, 'html.parser')

out = []
for el in soup.find_all(['h2', 'h3', 'table']):
    if el.name in ['h2', 'h3']:
        out.append(f"HEADING: {el.get_text(strip=True)}")
    elif el.name == 'table':
        first_row = el.find('tr')
        if first_row:
            tds = [td.get_text(strip=True) for td in first_row.find_all(['th', 'td'])]
            out.append(f"TABLE HEADERS: {tds}")

with open('fja_structure.txt', 'w', encoding='utf-8') as f:
    f.write("\n".join(out))
