from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.goto('https://www.glassdoor.com/Job/index.htm')
    
    # Wait for the page to be ready
    page.wait_for_load_state('networkidle')
    
    # Run fetch with relative URL to avoid CORS/CSP issues
    try:
        data = page.evaluate('''async () => {
            const res = await fetch('/autocomplete/location?locationTypeFilters=CITY,STATE,COUNTRY&caller=jobs&term=India');
            return await res.json();
        }''')
        print("Data:", data)
    except Exception as e:
        print("Error:", e)
        
    browser.close()
