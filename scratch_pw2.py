from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(headless=False)
    page = browser.new_page()
    response = page.goto('https://www.glassdoor.co.in/Job/computer-science-jobs.htm')
    print("Status:", response.status)
    print("Title:", page.title())
    browser.close()
