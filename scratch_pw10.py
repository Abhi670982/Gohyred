from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.goto('https://www.glassdoor.com/Job/index.htm')
    
    res = page.context.request.get('https://www.glassdoor.com/autocomplete/location?locationTypeFilters=CITY,STATE,COUNTRY&caller=jobs&term=India')
    print("Status:", res.status)
    print("Text:", res.text()[:100])
    browser.close()
