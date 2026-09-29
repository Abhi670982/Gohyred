import tls_client
import json

session = tls_client.Session(client_identifier='chrome_120')
payload = [{
    'operationName': 'JobSearchResultsQuery', 
    'variables': {
        'excludeJobListingIds': [], 
        'filterParams': [], 
        'keyword': 'software engineer', 
        'numJobsToShow': 30, 
        'locationType': 'N', 
        'locationId': 115, 
        'parameterUrlInput': 'IL.0,12_IN115', 
        'pageNumber': 1, 
        'pageCursor': None, 
        'fromage': None, 
        'sort': 'date'
    }, 
    'query': 'query JobSearchResultsQuery($excludeJobListingIds: [Long!], $keyword: String, $numJobsToShow: Int!, $locationType: LocationTypeEnum, $locationId: Int, $parameterUrlInput: String, $pageNumber: Int, $pageCursor: String, $fromage: Int, $sort: String, $filterParams: [FilterParams]) { jobListings( contextHolder: {excludeJobListingIds: $excludeJobListingIds, keyword: $keyword, locationType: $locationType, locationId: $locationId, parameterUrlInput: $parameterUrlInput, filterParams: $filterParams, searchParams: {fromage: $fromage, sort: $sort}} numJobsToShow: $numJobsToShow pageNumber: $pageNumber pageCursor: $pageCursor ) { jobListings { jobview { job { listingId jobTitleText } header { employerNameFromSearch locationName } } } } }'
}]

res = session.post('https://www.glassdoor.co.in/graph', json=payload, headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 'gd-csrf-token': 'dummy'})
print(res.status_code)
print(res.text[:200])
