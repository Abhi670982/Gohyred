import sys
import os
import requests
from bs4 import BeautifulSoup

url = "https://www.freejobalert.com/articles/abhyudaya-bank-recruitment-2026-apply-online-for-manager-credit-officer-and-more-posts-3069058"
r = requests.get(url, headers={'User-Agent': 'Mozilla/5.0'})
print(f"Status: {r.status_code}")
print(f"Length: {len(r.text)}")
soup = BeautifulSoup(r.text, 'html.parser')
for a in soup.find_all('a'):
    text = a.get_text(" ", strip=True).lower()
    if 'apply' in text or 'notification' in text or 'website' in text or 'click here' in text:
        print(f"LINK: {text} -> {a.get('href')}")
