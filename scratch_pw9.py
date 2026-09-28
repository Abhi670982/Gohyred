from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth
import tls_client

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.goto('https://www.glassdoor.com/')
    page.wait_for_load_state('networkidle')
    
    cookies = page.context.cookies()
    cookie_dict = {c['name']: c['value'] for c in cookies}
    
    browser.close()

session = tls_client.Session(client_identifier='chrome_120')
session.cookies.update(cookie_dict)
res = session.get('https://www.glassdoor.com/autocomplete/location?locationTypeFilters=CITY,STATE,COUNTRY&caller=jobs&term=India', headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'})
print(res.status_code)
print(res.text[:100])
