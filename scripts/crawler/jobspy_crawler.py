import sys
import json
import os
import re
import argparse
import logging
from datetime import datetime, timedelta, timezone
from jobspy import scrape_jobs
import pandas as pd

# ─────────────────────────────────────────────────────────────────────────────
# Glassdoor Playwright-Based Scraper
#
# ROOT CAUSE: Glassdoor blocks all plain HTTP clients (requests, tls-client,
# cloudscraper) with a 403 Cloudflare challenge.  The only reliable bypass is
# a real headless Chromium browser with playwright-stealth evasions applied.
#
# JobSpy's built-in Glassdoor scraper has TWO compounding failures:
#   1. `findPopularLocationAjax.htm` → now returns 403 (endpoint deprecated).
#   2. Every HTTP request to glassdoor.com gets Cloudflare-blocked before it
#      even reaches the location resolver or `/graph` API.
#
# Fix strategy:
#   • Use Playwright + playwright-stealth so Chromium looks like a real user.
#   • Navigate to the Glassdoor URL-encoded search page (e.g.
#     /Job/india-software-engineer-jobs-SRCH_IL.0,5_IN115_KO6,23.htm).
#   • Scrape server-rendered job cards from the DOM – no GraphQL or CSRF
#     token needed, eliminating the "location not parsed" / 400 errors
#     entirely.
#   • Format output to match JobSpy's DataFrame schema so downstream
#     ingestion (jobspy-ingest.ts) works unchanged.
# ─────────────────────────────────────────────────────────────────────────────

def _build_glassdoor_url(keyword: str, location: str, page_num: int = 1) -> str:
    """
    Build a Glassdoor search URL using path-slug encoding.

    Glassdoor URL pattern:
      /Job/<loc-slug>-<kw-slug>-jobs-SRCH_IL.0,<loc_len>_IN<loc_id>_KO<kw_start>,<kw_end>.htm
      ?p=<page>

    We use a known location-ID mapping for major Indian cities/regions and a
    generic fallback so that arbitrary locations still work.
    """
    LOCATION_MAP = {
        "india": ("india", 115, 0, 5),
        "delhi": ("delhi", 2897459, 0, 5),
        "new delhi": ("new-delhi", 2897459, 0, 9),
        "delhi ncr": ("delhi-ncr", 2897459, 0, 9),
        "gurugram": ("gurugram", 2879812, 0, 8),
        "gurgaon": ("gurgaon", 2879812, 0, 7),
        "noida": ("noida", 2285787, 0, 5),
        "bangalore": ("bangalore", 2277741, 0, 9),
        "bengaluru": ("bengaluru", 2277741, 0, 9),
        "mumbai": ("mumbai", 1275339, 0, 6),
        "pune": ("pune", 1259229, 0, 4),
        "hyderabad": ("hyderabad", 1269843, 0, 9),
        "chennai": ("chennai", 1264527, 0, 7),
        "kolkata": ("kolkata", 1275004, 0, 7),
        "ahmedabad": ("ahmedabad", 1279233, 0, 9),
        "united states": ("united-states", 1, 0, 13),
        "usa": ("united-states", 1, 0, 13),
        "united kingdom": ("uk", 2, 0, 14),
        "uk": ("uk", 2, 0, 2),
        "canada": ("canada", 3, 0, 6),
        "australia": ("australia", 16, 0, 9),
        "remote": ("remote", 11047, 0, 6),
    }

    loc_key = location.lower().strip()
    if loc_key in LOCATION_MAP:
        loc_slug, loc_id, loc_start, loc_end = LOCATION_MAP[loc_key]
    else:
        # Generic fallback: encode location and use India country-level ID
        loc_slug = re.sub(r"[^a-z0-9]+", "-", loc_key).strip("-")
        loc_id = 115  # India
        loc_start = 0
        loc_end = len(loc_slug)

    kw_slug = re.sub(r"[^a-z0-9]+", "-", keyword.lower().strip()).strip("-")
    loc_len = loc_end  # chars of location in the slug prefix
    kw_start = loc_len + 1  # 1 for the hyphen separator
    kw_end = kw_start + len(kw_slug)

    base = (
        f"https://www.glassdoor.com/Job/"
        f"{loc_slug}-{kw_slug}-jobs-"
        f"SRCH_IL.{loc_start},{loc_end}_IN{loc_id}_KO{kw_start},{kw_end}.htm"
    )
    if page_num > 1:
        base += f"?p={page_num}"
    return base


def _parse_posted_date(text: str) -> str | None:
    """
    Convert Glassdoor's compact/relative date strings to ISO dates.
    Formats seen in the wild:
      "30d+"  "1d"  "3d"  "2h"  "Just posted"  "Today"  "30+ days ago"  "1 day ago"
    Returns None if the date cannot be parsed (causes job to be skipped by validation).
    """
    if not text:
        return None
    text = text.lower().strip()
    now = datetime.now(timezone.utc)

    # Compact: "1d", "30d+", "3h", "45m"
    m = re.match(r"^(\d+)\s*d\+?$", text)
    if m:
        return (now - timedelta(days=int(m.group(1)))).strftime("%Y-%m-%d")
    m = re.match(r"^(\d+)\s*h\+?$", text)
    if m:
        return now.strftime("%Y-%m-%d")
    m = re.match(r"^(\d+)\s*m\+?$", text)
    if m:
        return now.strftime("%Y-%m-%d")

    # Verbose: "just posted", "today", "1 day ago", "3 days ago"
    if "just" in text or "today" in text or "hour" in text or "minute" in text:
        return now.strftime("%Y-%m-%d")
    if "yesterday" in text:
        return (now - timedelta(days=1)).strftime("%Y-%m-%d")
    m = re.search(r"(\d+)\+?\s*day", text)
    if m:
        return (now - timedelta(days=int(m.group(1)))).strftime("%Y-%m-%d")
    m = re.search(r"(\d+)\+?\s*week", text)
    if m:
        return (now - timedelta(days=int(m.group(1)) * 7)).strftime("%Y-%m-%d")
    m = re.search(r"(\d+)\+?\s*month", text)
    if m:
        return (now - timedelta(days=int(m.group(1)) * 30)).strftime("%Y-%m-%d")
    return None


def scrape_glassdoor_playwright(
    keyword: str,
    location: str,
    results_wanted: int = 30,
    hours_old: int = 720,
) -> list[dict]:
    """
    Playwright-based Glassdoor scraper.

    Returns a list of job dicts matching JobSpy's DataFrame column schema:
      title, company, location, job_url, date_posted, description,
      is_remote, job_type, site, id
    """
    try:
        from playwright.sync_api import sync_playwright
        from playwright_stealth import Stealth
    except ImportError as e:
        print(
            f"[Glassdoor-PW] Playwright / playwright-stealth not installed: {e}. "
            "Run: pip install playwright playwright-stealth && playwright install chromium",
            file=sys.stderr,
        )
        return []

    all_jobs: list[dict] = []
    cutoff_days = hours_old // 24

    # DOM extractor that runs inside the browser
    # Selectors verified by live DOM inspection of Glassdoor's current React build
    EXTRACTOR_JS = """
() => {
    const jobs = [];

    // Glassdoor renders job cards as <li> elements inside their JobsList
    const cards = document.querySelectorAll(
        'li[data-jobid], article[data-jobid], [class*="JobsList"] li, ' +
        '[class*="jobCard"], [class*="JobCard"], [class*="job-search-card"]'
    );

    for (const card of cards) {
        // ── Title + apply URL ────────────────────────────────────────────
        const titleEl = card.querySelector(
            '[class*="seoLink"], a[href*="/job-listing/"], a[href*="jl="]'
        );

        // ── Company name ─────────────────────────────────────────────────
        // Confirmed class fragment: EmployerProfile_compactEmployerName
        const companyEl = card.querySelector(
            '[class*="compactEmployerName"], [class*="EmployerProfile_employerName"], ' +
            '[class*="employer-name"], [class*="JobCard_employerName"], ' +
            '[data-test="employer-name"]'
        );

        // ── Location ─────────────────────────────────────────────────────
        // Confirmed class fragment: JobCard_location
        const locationEl = card.querySelector(
            '[class*="JobCard_location"], [class*="jobLocation"], ' +
            '[data-test="emp-location"]'
        );

        // ── Salary ───────────────────────────────────────────────────────
        // Confirmed class fragment: JobCard_salaryEstimate
        const salaryEl = card.querySelector(
            '[class*="salaryEstimate"], [class*="Salary"], [data-test="detailSalary"]'
        );

        // ── Posted date ──────────────────────────────────────────────────
        // Confirmed class fragment: JobCard_listingAge  e.g. "1d", "30d+"
        const dateEl = card.querySelector(
            '[class*="listingAge"], [class*="listing-age"], ' +
            '[data-test="job-age"], time'
        );

        if (!titleEl) continue;

        const href = titleEl.getAttribute("href") || "";
        const fullUrl = href.startsWith("http") ? href : "https://www.glassdoor.com" + href;

        // Extract numeric listing ID from URL (used for dedup)
        const idMatch = fullUrl.match(/jl=?(\d+)/);
        const jobId = idMatch ? idMatch[1] : null;

        const locText = locationEl ? locationEl.textContent.trim() : "";
        const titleText = titleEl.textContent ? titleEl.textContent.trim() : "";

        const isRemote = (
            locText.toLowerCase().includes("remote") ||
            titleText.toLowerCase().includes("remote")
        );

        jobs.push({
            title:       titleText,
            company:     companyEl ? companyEl.textContent.trim() : "",
            location:    locText,
            job_url:     fullUrl,
            salary_text: salaryEl ? salaryEl.textContent.trim() : null,
            age_text:    dateEl ? dateEl.textContent.trim() : null,
            is_remote:   isRemote,
            id:          jobId,
        });
    }
    return jobs;
}
"""

    print(f"[Glassdoor-PW] Launching stealth browser for: keyword='{keyword}' location='{location}'")

    try:
        with Stealth().use_sync(sync_playwright()) as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(
                user_agent=(
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/124.0.0.0 Safari/537.36"
                )
            )

            page_num = 1
            while len(all_jobs) < results_wanted:
                url = _build_glassdoor_url(keyword, location, page_num)
                print(f"[Glassdoor-PW] Fetching page {page_num}: {url}")

                try:
                    res = page.goto(url, timeout=30000)
                    if not res or res.status not in (200, 301, 302):
                        print(f"[Glassdoor-PW] Bad status {res.status if res else 'None'} — stopping.", file=sys.stderr)
                        break
                except Exception as nav_err:
                    print(f"[Glassdoor-PW] Navigation error: {nav_err}", file=sys.stderr)
                    break

                # Wait for job cards to be rendered
                try:
                    page.wait_for_selector(
                        '[class*="JobsList"], [data-jobid], [class*="jobCard"]',
                        timeout=10000,
                    )
                except Exception:
                    pass  # might still have results

                page.wait_for_timeout(2000)

                page_jobs: list[dict] = page.evaluate(EXTRACTOR_JS)
                if not page_jobs:
                    print(f"[Glassdoor-PW] No job cards found on page {page_num} — done.")
                    break

                print(f"[Glassdoor-PW] Page {page_num}: extracted {len(page_jobs)} raw cards.")
                all_jobs.extend(page_jobs)

                # Check if "Next" page exists
                has_next = page.locator('[data-test="pagination-next"], [aria-label="Next page"]').count() > 0
                if not has_next or len(all_jobs) >= results_wanted:
                    break

                page_num += 1
                page.wait_for_timeout(2000)

            browser.close()

    except Exception as e:
        print(f"[Glassdoor-PW] Fatal browser error: {e}", file=sys.stderr)
        return []

    # Post-process: normalize to JobSpy schema + apply date/freshness filter
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=cutoff_days)
    normalized: list[dict] = []

    seen_urls: set[str] = set()
    for raw in all_jobs[:results_wanted]:
        title = (raw.get("title") or "").strip()
        company = (raw.get("company") or "").strip()
        if not title or not company:
            continue

        job_url = raw.get("job_url", "")
        if job_url in seen_urls:
            continue
        seen_urls.add(job_url)

        date_str = _parse_posted_date(raw.get("age_text") or "")
        if not date_str:
            # No date → skip (consistent with JobSpy validation)
            continue

        date_obj = datetime.strptime(date_str, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        if date_obj < cutoff:
            continue  # too old

        normalized.append({
            "id":          raw.get("id"),
            "site":        "glassdoor",
            "title":       title,
            "company":     company,
            "location":    raw.get("location") or location,
            "job_url":     job_url,
            "job_url_direct": None,
            "date_posted": date_str,
            "description": f"{title} at {company}",
            "is_remote":   raw.get("is_remote", False),
            "job_type":    "internship" if "intern" in title.lower() else "fulltime",
            "salary_source": raw.get("salary_text"),
        })

    print(f"[Glassdoor-PW] After filtering: {len(normalized)} valid jobs.")
    return normalized


# ─────────────────────────────────────────────────────────────────────────────
# Error capture handler (unchanged)
# ─────────────────────────────────────────────────────────────────────────────

class ErrorCaptureHandler(logging.Handler):
    def __init__(self):
        super().__init__()
        self.errors = []

    def emit(self, record):
        if record.levelno >= logging.WARNING:
            self.errors.append(f"[{record.levelname}] {record.name}: {record.getMessage()}")


# ─────────────────────────────────────────────────────────────────────────────
# Main entry point
# ─────────────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="JobSpy Standalone Bulk Crawler")
    parser.add_argument("--keywords",        type=str, default="software engineer",              help="Search keywords")
    parser.add_argument("--location",        type=str, default="India",                          help="Search location")
    parser.add_argument("--results-wanted",  type=int, default=100,                              help="Number of results to fetch")
    parser.add_argument("--sites",           type=str, default="indeed,linkedin,zip_recruiter,glassdoor", help="Comma separated sites")
    parser.add_argument("--output",          type=str, default="scripts/jobspy_bulk_output.json", help="Path to save JSON output")

    args = parser.parse_args()

    # Parse sites list
    site_names    = [s.strip() for s in args.sites.split(",") if s.strip()]
    jobspy_sites  = [s for s in site_names if s != "glassdoor"]
    run_glassdoor = "glassdoor" in site_names

    # Setup log capturing
    capture_handler = ErrorCaptureHandler()
    root_logger = logging.getLogger()
    root_logger.addHandler(capture_handler)
    logging.captureWarnings(True)

    print("[JobSpy Python] Starting bulk crawl:")
    print(f"  Keywords       : {args.keywords}")
    print(f"  Location       : {args.location}")
    print(f"  Results Wanted : {args.results_wanted}")
    print(f"  Target Sites   : {site_names}")
    print(f"  Output File    : {args.output}")
    print(f"  Glassdoor Mode : {'Playwright (custom)' if run_glassdoor else 'Skipped'}")

    # ── Country resolution for Indeed (unchanged) ──────────────────────────
    country_indeed = None
    loc_lower = args.location.lower().strip()

    aliases = {
        "united states": "usa", "usa": "usa", "us": "usa",
        "united kingdom": "uk", "uk": "uk", "gb": "uk",
        "uae": "united arab emirates", "united arab emirates": "united arab emirates",
        "czech republic": "czech republic", "south korea": "south korea",
        "south africa": "south africa", "saudi arabia": "saudi arabia",
        "hong kong": "hong kong", "new zealand": "new zealand", "costa rica": "costa rica",
        "delhi ncr": "india", "delhi": "india", "new delhi": "india",
        "gurugram": "india", "gurgaon": "india", "noida": "india",
        "greater noida": "india", "faridabad": "india", "ghaziabad": "india",
        "bangalore": "india", "bengaluru": "india", "mumbai": "india",
        "pune": "india", "hyderabad": "india", "chennai": "india",
        "kolkata": "india", "ahmedabad": "india", "jaipur": "india",
        "lucknow": "india", "chandigarh": "india",
    }
    for alias, mapped in aliases.items():
        if alias in loc_lower:
            country_indeed = mapped
            break

    if not country_indeed:
        supported_countries = [
            "argentina", "australia", "austria", "bahrain", "belgium", "brazil",
            "canada", "chile", "china", "colombia", "costa rica", "czech republic",
            "denmark", "ecuador", "egypt", "finland", "france", "germany", "greece",
            "hong kong", "hungary", "india", "indonesia", "ireland", "israel", "italy",
            "japan", "kuwait", "luxembourg", "malaysia", "mexico", "morocco",
            "netherlands", "new zealand", "nigeria", "norway", "oman", "pakistan",
            "panama", "peru", "philippines", "poland", "portugal", "qatar", "romania",
            "saudi arabia", "singapore", "south africa", "south korea", "spain",
            "sweden", "switzerland", "taiwan", "thailand", "turkey", "ukraine",
            "united arab emirates", "uk", "usa", "venezuela", "vietnam",
        ]
        for country in supported_countries:
            if country in loc_lower or country.replace(" ", "") in loc_lower:
                country_indeed = country
                break

    if not country_indeed:
        print(
            f"[JobSpy Python Warning] Could not resolve country_indeed for location '{args.location}'. Defaulting to 'india'.",
            file=sys.stderr,
        )
        country_indeed = "india"

    # ── JobSpy fetch (non-Glassdoor sites) ────────────────────────────────
    error_occurred = None
    jobs_list: list[dict] = []

    if jobspy_sites:
        active_sites = list(jobspy_sites)
        jobs_df = None

        while active_sites and jobs_df is None:
            try:
                safe_country = country_indeed or "india"
                jobs_df = scrape_jobs(
                    site_name=active_sites,
                    search_term=args.keywords,
                    location=args.location,
                    results_wanted=args.results_wanted,
                    hours_old=720,
                    country_indeed=safe_country,
                )
                jobs_json = jobs_df.to_json(orient="records", date_format="iso")
                jobs_list = json.loads(jobs_json)
                print(f"[JobSpy Python] Successfully fetched {len(jobs_list)} raw jobs from JobSpy (Portals: {active_sites}).")
            except Exception as e:
                err_msg = str(e)
                site_to_remove = None

                if "Glassdoor is not available" in err_msg and "glassdoor" in active_sites:
                    site_to_remove = "glassdoor"
                elif "ZipRecruiter" in err_msg and "zip_recruiter" in active_sites:
                    site_to_remove = "zip_recruiter"
                elif ("Invalid country string" in err_msg or "country" in err_msg.lower()) and "indeed" in active_sites:
                    site_to_remove = "indeed"

                if site_to_remove:
                    print(
                        f"[JobSpy Python Warning] Country restriction detected for portal '{site_to_remove}'. Removing and retrying...",
                        file=sys.stderr,
                    )
                    active_sites.remove(site_to_remove)
                else:
                    error_occurred = err_msg
                    print(f"[JobSpy Python Error] Scraping failed: {error_occurred}", file=sys.stderr)
                    break
    else:
        print("[JobSpy Python] No non-Glassdoor sites requested — skipping JobSpy call.")

    # ── Glassdoor: Playwright scraper ─────────────────────────────────────
    glassdoor_jobs: list[dict] = []
    if run_glassdoor:
        glassdoor_jobs = scrape_glassdoor_playwright(
            keyword=args.keywords,
            location=args.location,
            results_wanted=args.results_wanted,
            hours_old=720,
        )
        print(f"[JobSpy Python] Glassdoor (Playwright): fetched {len(glassdoor_jobs)} jobs.")
        jobs_list.extend(glassdoor_jobs)

    # ── 30-Day Freshness Filter & Validation ──────────────────────────────
    validated_jobs = []
    skipped_expired        = 0
    skipped_invalid_title  = 0
    skipped_invalid_company = 0
    skipped_invalid_date   = 0

    now_utc     = datetime.now(timezone.utc)
    cutoff_date = now_utc - timedelta(days=30)

    for job in jobs_list:
        title   = job.get("title")
        company = job.get("company")
        if not title:
            skipped_invalid_title += 1
            continue
        if not company:
            skipped_invalid_company += 1
            continue

        posted_date_str = job.get("date_posted")
        if not posted_date_str:
            skipped_invalid_date += 1
            continue

        try:
            if "T" in str(posted_date_str):
                clean = str(posted_date_str).split(".")[0]
                date_posted = datetime.strptime(clean, "%Y-%m-%dT%H:%M:%S")
            else:
                date_posted = datetime.strptime(str(posted_date_str), "%Y-%m-%d")

            if date_posted.tzinfo is None:
                date_posted = date_posted.replace(tzinfo=timezone.utc)

            if date_posted < cutoff_date:
                skipped_expired += 1
                continue

            validated_jobs.append(job)

        except Exception:
            skipped_invalid_date += 1
            continue

    print("[JobSpy Python] Validation Summary:")
    print(f"  Accepted (< 30 days) : {len(validated_jobs)}")
    print(f"  Rejected (Expired)   : {skipped_expired}")
    print(f"  Rejected (No Title)  : {skipped_invalid_title}")
    print(f"  Rejected (No Company): {skipped_invalid_company}")
    print(f"  Rejected (No Date)   : {skipped_invalid_date}")

    output_data = {
        "metadata": {
            "keywords":            args.keywords,
            "location":            args.location,
            "sites":               site_names,
            "results_requested":   args.results_wanted,
            "total_raw_fetched":   len(jobs_list),
            "accepted_count":      len(validated_jobs),
            "expired_count":       skipped_expired,
            "invalid_title_count": skipped_invalid_title,
            "invalid_company_count": skipped_invalid_company,
            "invalid_date_count":  skipped_invalid_date,
            "error":               error_occurred,
            "portal_errors":       capture_handler.errors,
        },
        "jobs": validated_jobs,
    }

    try:
        os.makedirs(os.path.dirname(args.output) if os.path.dirname(args.output) else ".", exist_ok=True)
        with open(args.output, "w", encoding="utf-8") as f:
            json.dump(output_data, f, indent=2, ensure_ascii=False)
        print(f"[JobSpy Python] Validated jobs saved to: {args.output}")
    except Exception as e:
        print(f"[JobSpy Python Error] Failed writing output file: {e}", file=sys.stderr)


if __name__ == "__main__":
    main()
