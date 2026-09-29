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
        const dateEl = card.querySelector(
            '[class*="listing-age"], [class*="listingAge"], ' +
            '[data-test="job-age"], time, [class*="age"]'
        );
        const titleEl = card.querySelector('[class*="seoLink"], a[href*="/job-listing/"]');
        jobs.push({
            title: titleEl ? titleEl.textContent.trim() : '',
            age_text: dateEl ? dateEl.textContent.trim() : null,
            date_el_class: dateEl ? dateEl.className : null,
            all_text: card.textContent.trim().substring(0, 400)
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
        print('title:', d['title'][:60])
        print('age_text:', d['age_text'])
        print('date_el_class:', d['date_el_class'])
        print('all_text:', d['all_text'][:300])
        print('---')
    browser.close()
