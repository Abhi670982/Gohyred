from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth
import json

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.goto('https://www.glassdoor.com/findPopularLocationAjax.htm?maxLocationsToReturn=10&term=India')
    content = page.locator('body').inner_text()
    print("Content:", content)
    browser.close()
