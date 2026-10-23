import sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
import requests
from bs4 import BeautifulSoup

headers = {'User-Agent': 'Mozilla/5.0'}
url = 'https://www.freejobalert.com/articles/sbi-sco-recruitment-2026-apply-online-for-207-specialist-cadre-officers-posts-3066174'
resp = requests.get(url, headers=headers, timeout=20)
soup = BeautifulSoup(resp.text, 'html.parser')

# Scan ALL links in the page with context
print('=== All non-junk links with context ===')
JUNK = ['whatsapp', 'telegram', 't.me', 'facebook', 'instagram', 'twitter', 'x.com', 'youtube', 'google', 'freejobalert']
for a in soup.find_all('a', href=True):
    href = a['href']
    if not href.startswith('http'): continue
    if any(j in href.lower() for j in JUNK): continue
    
    parent = a.find_parent(['p', 'li', 'td'])
    ctx = parent.get_text(' ', strip=True)[:100] if parent else a.get_text(strip=True)
    print(f'CTX: {repr(ctx)}')
    print(f'URL: {href[:100]}')
    print()
