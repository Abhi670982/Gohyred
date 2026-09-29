from playwright.sync_api import sync_playwright
from playwright_stealth import stealth_sync

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    stealth_sync(page)
    response = page.goto('https://www.glassdoor.com/Job/computer-science-jobs.htm')
    print("Status:", response.status)
    print("Title:", page.title())
    browser.close()
