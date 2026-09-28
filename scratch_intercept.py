"""
Intercept the real CSRF token from network requests made by Glassdoor's own JS
"""
from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth
import json

captured_token = None
captured_jobs = None

def on_request(request):
    global captured_token
    if '/graph' in request.url and request.method == 'POST':
        headers = request.headers
        token = headers.get('gd-csrf-token')
        if token:
            captured_token = token
            print("Captured CSRF token:", token[:30], "...")

def on_response(response):
    global captured_jobs
    if '/graph' in response.url and 'JobSearchResultsQuery' in (response.request.post_data or ''):
        try:
            data = response.json()
            captured_jobs = data
            print("Captured job response length:", len(str(data)))
        except:
            pass

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.on("request", on_request)
    page.on("response", on_response)
    
    # Navigate to a Glassdoor job search page - this triggers the JS to make the /graph call
    print("Loading Glassdoor job search page...")
    page.goto('https://www.glassdoor.com/Job/india-software-engineer-jobs-SRCH_IL.0,5_IN115_KO6,23.htm')
    page.wait_for_timeout(5000)
    
    print("Captured token:", captured_token)
    if captured_jobs:
        print("Captured jobs sample:", str(captured_jobs)[:300])
    
    browser.close()
