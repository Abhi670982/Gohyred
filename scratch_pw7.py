from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth

def handle_request(request):
    if "ocation" in request.url.lower() or "suggest" in request.url.lower() or "graph" in request.url.lower():
        print("Req:", request.url)

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.on("request", handle_request)
    page.goto('https://www.glassdoor.com/Job/index.htm')
    
    # type in search bar
    page.locator('input#searchBar-location').fill('India')
    page.wait_for_timeout(3000)
    
    browser.close()
