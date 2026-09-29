from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.goto('https://www.glassdoor.com/Job/index.htm')
    page.wait_for_load_state('networkidle')
    
    loc_data = page.evaluate('''async () => {
        const res = await fetch('/autocomplete/location?locationTypeFilters=CITY,STATE,COUNTRY&caller=jobs&term=India');
        return await res.json();
    }''')
    
    jobs_data = page.evaluate('''async (locId) => {
        const payload = [{
            "operationName": "JobSearchResultsQuery",
            "variables": {
                "excludeJobListingIds": [],
                "filterParams": [],
                "keyword": "software engineer",
                "numJobsToShow": 5,
                "locationType": "N",
                "locationId": locId,
                "parameterUrlInput": "IL.0,12_IN" + locId,
                "pageNumber": 1,
                "pageCursor": null,
                "fromage": null,
                "sort": "date"
            },
            "query": "query JobSearchResultsQuery($excludeJobListingIds: [Long!], $keyword: String, $numJobsToShow: Int!, $locationType: LocationTypeEnum, $locationId: Int, $parameterUrlInput: String, $pageNumber: Int, $pageCursor: String, $fromage: Int, $sort: String, $filterParams: [FilterParams]) { jobListings( contextHolder: {excludeJobListingIds: $excludeJobListingIds, keyword: $keyword, locationType: $locationType, locationId: $locationId, parameterUrlInput: $parameterUrlInput, filterParams: $filterParams, searchParams: {fromage: $fromage, sort: $sort}} numJobsToShow: $numJobsToShow pageNumber: $pageNumber pageCursor: $pageCursor ) { jobListings { jobview { job { listingId jobTitleText } header { employerNameFromSearch locationName } } } } }"
        }];
        
        let token = "dummy";
        const match = document.documentElement.innerHTML.match(/"token":\s*"([^"]+)"/);
        if (match) {
            token = match[1];
        } else {
            // Check Apollo State
            const apolloMatch = document.documentElement.innerHTML.match(/"gdId":"([^"]+)"/);
            if (apolloMatch) token = apolloMatch[1]; // fallback?
        }
        
        const res = await fetch('/graph', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'gd-csrf-token': token
            },
            body: JSON.stringify(payload)
        });
        return await res.json();
    }''', loc_data[0]['locationId'])
    
    print("Jobs:", jobs_data)
    browser.close()
