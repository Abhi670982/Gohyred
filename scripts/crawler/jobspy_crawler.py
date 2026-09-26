import sys
import json
import os
import argparse
import logging
from datetime import datetime, timedelta, timezone
from jobspy import scrape_jobs
import pandas as pd

# Custom logging handler to capture warnings and errors from JobSpy
class ErrorCaptureHandler(logging.Handler):
    def __init__(self):
        super().__init__()
        self.errors = []

    def emit(self, record):
        # Capture warning, error, and critical logs
        if record.levelno >= logging.WARNING:
            self.errors.append(f"[{record.levelname}] {record.name}: {record.getMessage()}")

def main():
    parser = argparse.ArgumentParser(description="JobSpy Standalone Bulk Crawler")
    parser.add_argument("--keywords", type=str, default="software engineer", help="Search keywords")
    parser.add_argument("--location", type=str, default="India", help="Search location")
    parser.add_argument("--results-wanted", type=int, default=100, help="Number of results to fetch")
    parser.add_argument("--sites", type=str, default="indeed,linkedin,zip_recruiter,glassdoor", help="Comma separated sites")
    parser.add_argument("--output", type=str, default="scripts/jobspy_bulk_output.json", help="Path to save JSON output")
    
    args = parser.parse_args()
    
    # Parse sites list
    site_names = [s.strip() for s in args.sites.split(",") if s.strip()]
    
    # Setup log capturing
    capture_handler = ErrorCaptureHandler()
    root_logger = logging.getLogger()
    root_logger.addHandler(capture_handler)
    # Ensure warnings are captured too
    logging.captureWarnings(True)
    
    # Log start parameters
    print(f"[JobSpy Python] Starting bulk crawl:")
    print(f"  Keywords       : {args.keywords}")
    print(f"  Location       : {args.location}")
    print(f"  Results Wanted : {args.results_wanted}")
    print(f"  Target Sites   : {site_names}")
    print(f"  Output File    : {args.output}")

    # Map general location names to country indeed parameter if needed
    country_indeed = None
    loc_lower = args.location.lower().strip()
    
    aliases = {
        "united states": "usa",
        "usa": "usa",
        "us": "usa",
        "united kingdom": "uk",
        "uk": "uk",
        "gb": "uk",
        "uae": "united arab emirates",
        "united arab emirates": "united arab emirates",
        "czech republic": "czech republic",
        "south korea": "south korea",
        "south africa": "south africa",
        "saudi arabia": "saudi arabia",
        "hong kong": "hong kong",
        "new zealand": "new zealand",
        "costa rica": "costa rica",
        # Indian city/region aliases → "india" for Indeed country_indeed
        "delhi ncr": "india",
        "delhi": "india",
        "new delhi": "india",
        "gurugram": "india",
        "gurgaon": "india",
        "noida": "india",
        "greater noida": "india",
        "faridabad": "india",
        "ghaziabad": "india",
        "bangalore": "india",
        "bengaluru": "india",
        "mumbai": "india",
        "pune": "india",
        "hyderabad": "india",
        "chennai": "india",
        "kolkata": "india",
        "ahmedabad": "india",
        "jaipur": "india",
        "lucknow": "india",
        "chandigarh": "india",
    }
    
    for alias, mapped in aliases.items():
        if alias in loc_lower:
            country_indeed = mapped
            break
            
    if not country_indeed:
        supported_countries = [
            "argentina", "australia", "austria", "bahrain", "belgium", "brazil", "canada", "chile", "china",
            "colombia", "costa rica", "czech republic", "denmark", "ecuador", "egypt", "finland", "france",
            "germany", "greece", "hong kong", "hungary", "india", "indonesia", "ireland", "israel", "italy",
            "japan", "kuwait", "luxembourg", "malaysia", "mexico", "morocco", "netherlands", "new zealand",
            "nigeria", "norway", "oman", "pakistan", "panama", "peru", "philippines", "poland", "portugal",
            "qatar", "romania", "saudi arabia", "singapore", "south africa", "south korea", "spain", "sweden",
            "switzerland", "taiwan", "thailand", "turkey", "ukraine", "united arab emirates", "uk", "usa",
            "venezuela", "vietnam"
        ]
        for country in supported_countries:
            if country in loc_lower or country.replace(" ", "") in loc_lower:
                country_indeed = country
                break

    # Fallback: if still None, default to "india" for Indian-region queries
    # (prevents Country.from_string(None) → NoneType.strip() crash)
    if not country_indeed:
        print(f"[JobSpy Python Warning] Could not resolve country_indeed for location '{args.location}'. Defaulting to 'india'.", file=sys.stderr)
        country_indeed = "india"

    error_occurred = None
    jobs_list = []
    active_sites = list(site_names)
    jobs = None

    # Validate country_indeed is set (required by JobSpy)
    if not country_indeed:
        country_indeed = "india"
        print(f"[JobSpy Python Warning] country_indeed was None after all resolution. Defaulting to 'india'.", file=sys.stderr)

    while len(active_sites) > 0 and jobs is None:
        try:
            # Request jobs from JobSpy
            # Set hours_old=720 to filter for 30 days at the source level
            # Ensure country_indeed is never None (prevents NoneType.strip() crash)
            safe_country = country_indeed or "india"
            jobs = scrape_jobs(
                site_name=active_sites,
                search_term=args.keywords,
                location=args.location,
                results_wanted=args.results_wanted,
                hours_old=720,
                country_indeed=safe_country
            )
            
            # Serialize DataFrame cleanly handling NaNs and Timestamps
            jobs_json = jobs.to_json(orient="records", date_format="iso")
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
                print(f"[JobSpy Python Warning] Country restriction detected for portal '{site_to_remove}'. Removing and retrying scrape...", file=sys.stderr)
                active_sites.remove(site_to_remove)
            else:
                # Unresolvable or fatal error, terminate loop
                error_occurred = err_msg
                print(f"[JobSpy Python Error] Scraping failed: {error_occurred}", file=sys.stderr)
                break

    # 30-Day Freshness Filter & Validation on Python side as Level-1 check
    validated_jobs = []
    skipped_expired = 0
    skipped_invalid_title = 0
    skipped_invalid_company = 0
    skipped_invalid_date = 0
    
    now_utc = datetime.now(timezone.utc)
    cutoff_date = now_utc - timedelta(days=30)
    
    for job in jobs_list:
        # 1. Basic validation (title and company are required)
        title = job.get("title")
        company = job.get("company")
        if not title:
            skipped_invalid_title += 1
            continue
        if not company:
            skipped_invalid_company += 1
            continue
            
        # 2. Date validation (must have reliable date and be <= 30 days old)
        posted_date_str = job.get("date_posted")
        if not posted_date_str:
            skipped_invalid_date += 1
            continue
            
        try:
            # Parse date string from ISO format
            date_posted = None
            if "T" in posted_date_str:
                clean_date_str = posted_date_str.split(".")[0]
                date_posted = datetime.strptime(clean_date_str, "%Y-%m-%dT%H:%M:%S")
            else:
                date_posted = datetime.strptime(posted_date_str, "%Y-%m-%d")
            
            # Make timezone aware if naive
            if date_posted.tzinfo is None:
                date_posted = date_posted.replace(tzinfo=timezone.utc)
                
            # Expiry check
            if date_posted < cutoff_date:
                skipped_expired += 1
                continue
                
            validated_jobs.append(job)
            
        except Exception as date_err:
            skipped_invalid_date += 1
            continue

    print(f"[JobSpy Python] Validation Summary:")
    print(f"  Accepted (< 30 days) : {len(validated_jobs)}")
    print(f"  Rejected (Expired)   : {skipped_expired}")
    print(f"  Rejected (No Title)  : {skipped_invalid_title}")
    print(f"  Rejected (No Company): {skipped_invalid_company}")
    print(f"  Rejected (No Date)   : {skipped_invalid_date}")

    # Write output JSON containing metadata + validated jobs
    output_data = {
        "metadata": {
            "keywords": args.keywords,
            "location": args.location,
            "sites": site_names,
            "results_requested": args.results_wanted,
            "total_raw_fetched": len(jobs_list),
            "accepted_count": len(validated_jobs),
            "expired_count": skipped_expired,
            "invalid_title_count": skipped_invalid_title,
            "invalid_company_count": skipped_invalid_company,
            "invalid_date_count": skipped_invalid_date,
            "error": error_occurred,
            "portal_errors": capture_handler.errors
        },
        "jobs": validated_jobs
    }
    
    try:
        os.makedirs(os.path.dirname(args.output), exist_ok=True)
        with open(args.output, "w", encoding="utf-8") as f:
            json.dump(output_data, f, indent=2, ensure_ascii=False)
        print(f"[JobSpy Python] Validated jobs saved to: {args.output}")
    except Exception as e:
        print(f"[JobSpy Python Error] Failed writing output file: {e}", file=sys.stderr)

if __name__ == "__main__":
    main()
