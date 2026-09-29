"""
Intercept the real CSRF token and actual job response from Glassdoor's own JS
"""
from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth
import json

captured_token = None
captured_jobs = None

def on_request(request):
    global captured_token
    if '/graph' in request.url and request.method == 'POST':
        headers = dict(request.headers)
        token = headers.get('gd-csrf-token')
        if token and token != '1':
            captured_token = token
            print("Captured real CSRF token:", token[:50], "...")

def on_response(response):
    global captured_jobs
    if '/graph' in response.url:
        try:
            post_data = response.request.post_data or ''
            if 'JobSearchResultsQuery' in post_data or 'jobListings' in post_data:
                data = response.json()
                if isinstance(data, list) and data and 'data' in data[0]:
                    captured_jobs = data
                    print("Captured real job response!")
        except:
            pass

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.on("request", on_request)
    page.on("response", on_response)
    
    print("Loading Glassdoor job search page...")
    page.goto('https://www.glassdoor.com/Job/india-software-engineer-jobs-SRCH_IL.0,5_IN115_KO6,23.htm')
    page.wait_for_timeout(6000)
    
    print("Captured token:", captured_token)
    if captured_jobs:
        print("Captured jobs sample:", str(captured_jobs)[:500])
    
    # If we have a token, try reusing it
    if captured_token:
        result = page.evaluate(f'''async () => {{
            const payload = [{{
                "operationName": "JobSearchResultsQuery",
                "variables": {{
                    "excludeJobListingIds": [],
                    "filterParams": [],
                    "keyword": "software engineer",
                    "numJobsToShow": 5,
                    "locationType": "N",
                    "locationId": 115,
                    "parameterUrlInput": "IL.0,12_IN115",
                    "pageNumber": 1,
                    "pageCursor": null,
                    "fromage": null,
                    "sort": "date"
                }},
                "query": "query JobSearchResultsQuery($excludeJobListingIds: [Long!], $keyword: String, $numJobsToShow: Int!, $locationType: LocationTypeEnum, $locationId: Int, $parameterUrlInput: String, $pageNumber: Int, $pageCursor: String, $fromage: Int, $sort: String, $filterParams: [FilterParams]) {{ jobListings( contextHolder: {{excludeJobListingIds: $excludeJobListingIds, keyword: $keyword, locationType: $locationType, locationId: $locationId, parameterUrlInput: $parameterUrlInput, filterParams: $filterParams, searchParams: {{fromage: $fromage, sort: $sort}}}} numJobsToShow: $numJobsToShow pageNumber: $pageNumber pageCursor: $pageCursor ) {{ jobListings {{ jobview {{ job {{ listingId jobTitleText }} header {{ employerNameFromSearch locationName }} }} }} }} }}"
            }}];
            
            const res = await fetch('/graph', {{
                method: 'POST',
                headers: {{
                    'Content-Type': 'application/json',
                    'gd-csrf-token': '{captured_token}'
                }},
                body: JSON.stringify(payload)
            }});
            return await res.json();
        }}''')
        print("Result with token:", str(result)[:500])
    
    browser.close()
