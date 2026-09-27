import sys
sys.stdout.reconfigure(encoding='utf-8')

from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth

EXTRACTOR_JS = """
() => {
    const jobs = [];
    const cards = document.querySelectorAll(
        'li[data-jobid], article[data-jobid], [class*="JobsList"] li, ' +
        '[class*="jobCard"], [class*="JobCard"], [class*="job-search-card"]'
    );
    
    for (const card of Array.from(cards).slice(0, 3)) {
        const dateEl = card.querySelector('[class*="listingAge"], [class*="listing-age"], [data-test="job-age"], time');
        const titleEl = card.querySelector('[class*="seoLink"], a[href*="/job-listing/"]');
        const companyEl = card.querySelector('[class*="compactEmployerName"]');
        jobs.push({
            title: titleEl ? titleEl.textContent.trim() : '',
            company: companyEl ? companyEl.textContent.trim() : '',
            age_text: dateEl ? dateEl.textContent.trim() : null,
            date_el_class: dateEl ? dateEl.className : null,
        });
    }
    return jobs;
}
"""

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.goto('https://www.glassdoor.com/Job/india-software-engineer-jobs-SRCH_IL.0,5_IN115_KO6,23.htm')
    page.wait_for_timeout(3000)
    data = page.evaluate(EXTRACTOR_JS)
    for d in data:
        print(f"title: {d['title'][:60]!r}")
        print(f"company: {d['company']!r}")
        print(f"age_text: {d['age_text']!r}")
        print(f"date_el_class: {d['date_el_class']!r}")
        print("---")
    browser.close()
