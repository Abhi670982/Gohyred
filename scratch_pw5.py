from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth
import json

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.goto('https://www.glassdoor.com/Job/index.htm')
    
    # Run fetch inside browser to get location ID
    location_data = page.evaluate('''async () => {
        const res = await fetch('https://www.glassdoor.com/findPopularLocationAjax.htm?maxLocationsToReturn=10&term=India');
        return await res.json();
    }''')
    print("Location Data:", location_data)
    
    browser.close()
