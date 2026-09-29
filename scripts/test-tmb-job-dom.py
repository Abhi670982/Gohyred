import requests
from bs4 import BeautifulSoup

resp = requests.get("https://www.freejobalert.com/articles/tmb-recruitment-2026-apply-online-for-senior-relationship-manager-relationship-manager-posts-3069007", headers={'User-Agent': 'Mozilla/5.0'})
soup = BeautifulSoup(resp.text, 'html.parser')
for tbl in soup.find_all('table'):
    print(tbl.prettify())
    print("\n----------------\n")
