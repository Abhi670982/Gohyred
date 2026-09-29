"""
Test: Get CSRF token from Glassdoor's Apollo state or script tags
"""
from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth
import json, re

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.goto('https://www.glassdoor.com/Job/software-engineer-jobs-SRCH_KO0,17.htm')
    page.wait_for_load_state('networkidle')
    
    result = page.evaluate('''async () => {
        // Try fetching graph without CSRF first 
        const payload = [{
            "operationName": "JobSearchResultsQuery",
            "variables": {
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
            },
            "query": "query JobSearchResultsQuery($excludeJobListingIds: [Long!], $keyword: String, $numJobsToShow: Int!, $locationType: LocationTypeEnum, $locationId: Int, $parameterUrlInput: String, $pageNumber: Int, $pageCursor: String, $fromage: Int, $sort: String, $filterParams: [FilterParams]) { jobListings( contextHolder: {excludeJobListingIds: $excludeJobListingIds, keyword: $keyword, locationType: $locationType, locationId: $locationId, parameterUrlInput: $parameterUrlInput, filterParams: $filterParams, searchParams: {fromage: $fromage, sort: $sort}} numJobsToShow: $numJobsToShow pageNumber: $pageNumber pageCursor: $pageCursor ) { jobListings { jobview { job { listingId jobTitleText } header { employerNameFromSearch locationName } } } } }"
        }];
        
        // Try without CSRF token - no header
        const res = await fetch('/graph', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        return {status: res.status, text: await res.text()};
    }''')
    
    print("Status:", result['status'])
    print("Response:", result['text'][:500])
    browser.close()
