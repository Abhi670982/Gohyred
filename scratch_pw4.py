from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    response = page.goto('https://www.glassdoor.com/Job/index.htm')
    print('Status:', response.status)
    print('Title:', page.title())
    browser.close()
