import sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
import requests
from bs4 import BeautifulSoup

headers = {'User-Agent': 'Mozilla/5.0'}
url = 'https://www.freejobalert.com/articles/sbi-sco-recruitment-2026-apply-online-for-207-specialist-cadre-officers-posts-3066174'
resp = requests.get(url, headers=headers, timeout=20)
soup = BeautifulSoup(resp.text, 'html.parser')

for h2 in soup.find_all('h2'):
    if 'important link' in h2.get_text(strip=True).lower():
        print('Found:', h2.get_text(strip=True))
        # Check what siblings look like - iterate through ALL next siblings
        nxt = h2.find_next_sibling()
        count = 0
        while nxt and count < 20:
            tag = nxt.name if hasattr(nxt, 'name') else 'text'
            txt = nxt.get_text(' ', strip=True)[:80] if hasattr(nxt, 'get_text') else str(nxt)[:80]
            print(f'  TAG={tag} | TEXT={repr(txt)}')
            if hasattr(nxt, 'find_all'):
                for a in nxt.find_all('a', href=True):
                    print(f'    LINK: {repr(a.get_text(strip=True))} => {a["href"][:100]}')
            nxt = nxt.find_next_sibling()
            count += 1
        break
