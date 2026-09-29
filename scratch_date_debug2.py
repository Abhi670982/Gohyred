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
    
    // Get all text spans/divs in first card to find date
    const firstCard = cards[0];
    if (!firstCard) return [];
    
    const allEls = [];
    firstCard.querySelectorAll('span, div, time, p').forEach(el => {
        const text = el.textContent.trim();
        if (text && text.length < 80) {
            allEls.push({text, cls: el.className.substring(0, 80), tag: el.tagName});
        }
    });
    return allEls;
}
"""

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    page.goto('https://www.glassdoor.com/Job/india-software-engineer-jobs-SRCH_IL.0,5_IN115_KO6,23.htm')
    page.wait_for_timeout(3000)
    data = page.evaluate(EXTRACTOR_JS)
    for d in data[:30]:
        print(f"[{d['tag']}] cls={d['cls'][:60]!r} | text={d['text'][:60]!r}")
    browser.close()
