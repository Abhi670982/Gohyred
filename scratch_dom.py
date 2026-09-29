"""
Strategy: Load Glassdoor job search URL via Playwright Stealth,
then scrape job cards directly from the DOM.
Glassdoor renders job cards server-side for basic details.
"""
from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth
import json, re

def scrape_glassdoor_via_playwright(keyword="software engineer", location="India", max_jobs=30):
    results = []
    
    with Stealth().use_sync(sync_playwright()) as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()
        
        # Build search URL - Glassdoor accepts keyword in URL slug
        kw_slug = keyword.strip().replace(" ", "-").lower()
        url = f'https://www.glassdoor.com/Job/{location.lower()}-{kw_slug}-jobs-SRCH_IL.0,{len(location)}_IN115_KO{len(location)+1},{len(location)+1+len(keyword)}.htm'
        
        # Try generic search URL if location is "India"
        url = f'https://www.glassdoor.com/Job/india-{kw_slug}-jobs-SRCH_IL.0,5_IN115_KO6,{6+len(keyword)}.htm'
        print(f"Loading: {url}")
        
        res = page.goto(url)
        print(f"Status: {res.status}")
        print(f"Title: {page.title()}")
        page.wait_for_timeout(3000)
        
        # Try scraping job cards from DOM
        jobs_data = page.evaluate('''() => {
            const results = [];
            
            // Try multiple selectors Glassdoor uses
            const cards = document.querySelectorAll(
                'li[data-jobid], article[data-jobid], [class*="JobsList"] li, [class*="jobCard"], [class*="JobCard"]'
            );
            
            for (const card of cards) {
                const titleEl = card.querySelector('[class*="JobCard_seoLink"], [class*="jobTitle"], a[href*="/job-listing/"]');
                const companyEl = card.querySelector('[class*="EmployerProfile"], [class*="employer-name"], [class*="jobEmpolyerName"]');
                const locationEl = card.querySelector('[class*="jobLocation"], [class*="location-"]');
                const linkEl = card.querySelector('a[href*="/job-listing/"]');
                
                if (titleEl) {
                    results.push({
                        title: titleEl.textContent?.trim() || '',
                        company: companyEl?.textContent?.trim() || '',
                        location: locationEl?.textContent?.trim() || '',
                        url: linkEl?.href || ''
                    });
                }
            }
            return results;
        }''')
        
        print(f"Found {len(jobs_data)} job cards")
        if jobs_data:
            print("Sample:", jobs_data[0])
        
        # Try alternate approach: check what's in page source
        content = page.content()
        print("\nHTML snippet (looking for job data):")
        # Look for job data in JSON in page
        json_matches = re.findall(r'"jobTitleText":"([^"]+)"', content)
        print(f"jobTitleText matches: {json_matches[:5]}")
        
        browser.close()
        return jobs_data

scrape_glassdoor_via_playwright()
