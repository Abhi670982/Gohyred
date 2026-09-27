"""
Test: can we get the CSRF token properly and does the graph API work?
"""
from playwright.sync_api import sync_playwright
from playwright_stealth import Stealth

with Stealth().use_sync(sync_playwright()) as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    
    # Navigate to actual job search page first to get valid session/token
    page.goto('https://www.glassdoor.com/Job/software-engineer-jobs-SRCH_KO0,17.htm')
    page.wait_for_load_state('networkidle')
    
    result = page.evaluate('''async () => {
        // Extract CSRF token - try multiple patterns
        const html = document.documentElement.innerHTML;
        const patterns = [
            /"token":\\s*"([^"]+)"/,
            /"csrfToken":\\s*"([^"]+)"/,
            /window\\.csrfToken\\s*=\\s*"([^"]+)"/,
        ];
        let token = null;
        for (const p of patterns) {
            const m = html.match(p);
            if (m) { token = m[1]; break; }
        }
        
        // Also grab cookies to check gdId
        const cookieToken = document.cookie.match(/(?:^|;\\s*)(?:gdId|GSESSIONID|_ga)=([^;]*)/);
        
        return {
            token,
            cookieKeys: document.cookie.split(";").map(c => c.trim().split("=")[0]),
            sampleHtml: html.substring(0, 300)
        };
    }''')
    
    print("Token:", result['token'])
    print("Cookie keys:", result['cookieKeys'])
    print("Sample HTML:", result['sampleHtml'])
    browser.close()
