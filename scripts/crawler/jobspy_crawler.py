"""
JobSpy — Python crawl worker.

Invoked once per search configuration by scripts/crawler/run-jobspy-bulk.ts (or
src/lib/crawler-orchestrator/jobspy-runner.ts). Writes a single JSON payload
that the shared Node ingestion pipeline consumes.

Design notes that matter operationally:

* **Per-site isolation.** JobSpy's `scrape_jobs` resolves futures with
  `future.result()` inside `as_completed`, so a single failing board re-raises
  and discards every other board's results. Worse, `Site[NAME.upper()]` raises
  `KeyError` for an unknown name before any request is made. This worker
  therefore validates the requested site list up front and calls `scrape_jobs`
  once PER SITE, so one blocked board can never erase the others' output.

* **Honest status.** A board that returns zero rows is reported as
  `empty`, not as success, and a board that raises is reported as `failed`
  with its reason. A run in which nothing was retrieved is never reported as a
  success — that is what previously made blocked boards look healthy.

* **UTC-explicit dates.** JobSpy serialises `date.Timestamp` values without a
  zone. Those are emitted here with an explicit `Z` so the Node side cannot
  reinterpret them in the server's local timezone (which shifted Indian
  postings by +05:30 and pushed fresh jobs across the 30-day freshness rule).
"""

import argparse
import json
import logging
import os
import re
import sys
import time
from datetime import date as date_cls
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit

# Job boards implemented by the pinned python-jobspy release
# (jobspy.typedefs.Site). Anything else raises KeyError inside scrape_jobs, so
# it is filtered out here and reported instead of silently dropped.
SUPPORTED_JOBSPY_SITES = (
    "indeed",
    "linkedin",
    "zip_recruiter",
    "glassdoor",
    "google",
    "bayt",
    "naukri",
    "bdjobs",
)

# Product freshness rule, mirrored in jobspy-normalize.ts.
FRESHNESS_DAYS = 30

# Default window handed to JobSpy so the boards themselves avoid paging through
# months of stale listings. Kept in sync with FRESHNESS_DAYS.
HOURS_OLD = FRESHNESS_DAYS * 24

# Glassdoor request budget for one scrape. The budget is deliberately a hard
# ceiling rather than a "retry until it works" loop: a crawl that costs more
# requests than it returns rows is worse than reporting the failure honestly.
GLASSDOOR_MAX_ATTEMPTS = 3
GLASSDOOR_MAX_LOAD_MORE = 2

# Boards that JobSpy accepts but that cannot currently return rows. Recorded so
# an always-empty board is not re-investigated from scratch on every run.
#   google: JobSpy 1.1.82's Google scraper reads Google Jobs results via the
#           `jsname="Yust4d"` / `data-async-fc` markup. Google serves HTTP 200
#           but no longer emits that attribute, so the scraper finds zero jobs
#           and raises nothing. Fixing this needs a new selector strategy, not
#           a parameter change.
KNOWN_EMPTY_SITES = {
    "google": "JobSpy 1.1.82 Google selector no longer matches Google Jobs markup (always 0 rows).",
}


# ─────────────────────────────────────────────────────────────────────────────
# Glassdoor Playwright scraper
#
# Glassdoor blocks plain HTTP clients (requests, tls-client, cloudscraper) with
# a 403 Cloudflare challenge, and JobSpy's built-in Glassdoor scraper resolves
# zero jobs for the same reason. The only mechanism found to reach a rendered
# listing page is a real headless Chromium with playwright-stealth evasions.
#
# It still receives 403 from Cloudflare on many networks; that is surfaced as a
# per-site `failed` status rather than being hidden behind an empty result.
# ─────────────────────────────────────────────────────────────────────────────

def glassdoor_base_url(country_indeed: str | None) -> str:
    """Return the Glassdoor origin that actually serves `country_indeed`.

    Glassdoor is split per country: JobSpy's `Country` enum maps `india` to
    `glassdoor.co.in` and `usa` to `glassdoor.com`. Hitting the `.com` origin for
    an Indian search silently serves US-first listings, which is why Gurugram
    queries were returning "Remote"/"Tempe, AZ" cards. The country is therefore
    resolved from the search location and used to pick the origin.
    """
    fallback = "https://www.glassdoor.com/"
    if not country_indeed:
        return fallback
    try:
        from jobspy.model import Country
        return Country.from_string(country_indeed).get_glassdoor_url()
    except Exception:  # noqa: BLE001 - unknown country: keep the legacy origin
        print(
            f"[Glassdoor-PW] no Glassdoor origin for country '{country_indeed}'; "
            f"using {fallback}",
            file=sys.stderr,
        )
        return fallback


def _build_glassdoor_url(
    keyword: str,
    location: str,
    page_num: int = 1,
    base_url: str = "https://www.glassdoor.com/",
) -> str:
    """
    Build a Glassdoor search URL using path-slug encoding.

    Glassdoor URL pattern:
      /Job/<loc-slug>-<kw-slug>-jobs-SRCH_IL.0,<loc_len>_IN<loc_id>_KO<kw_start>,<kw_end>.htm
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
        loc_slug = re.sub(r"[^a-z0-9]+", "-", loc_key).strip("-")
        loc_id = 115
        loc_start = 0
        loc_end = len(loc_slug)

    kw_slug = re.sub(r"[^a-z0-9]+", "-", keyword.lower().strip()).strip("-")
    kw_start = loc_end + 1
    kw_end = kw_start + len(kw_slug)

    base = urljoin(
        base_url.rstrip("/") + "/",
        f"Job/{loc_slug}-{kw_slug}-jobs-"
        f"SRCH_IL.{loc_start},{loc_end}_IN{loc_id}_KO{kw_start},{kw_end}.htm",
    )
    if page_num > 1:
        base += f"?p={page_num}"
    return base


# City names that users and Glassdoor spell differently. Matching a posting
# against the user's own spelling alone silently dropped legitimate rows
# (a "Gurgaon" search must still accept a card that says "Gurugram").
_LOCATION_ALIASES: dict[str, tuple[str, ...]] = {
    "gurugram": ("gurugram", "gurgaon"),
    "gurgaon": ("gurgaon", "gurugram"),
    "bengaluru": ("bengaluru", "bangalore"),
    "bangalore": ("bangalore", "bengaluru"),
    "new delhi": ("new delhi", "delhi", "ncr"),
    "delhi ncr": ("delhi ncr", "delhi", "ncr", "gurugram", "gurgaon", "noida", "faridabad"),
    "delhi": ("delhi",),
    "noida": ("noida",),
    "greater noida": ("greater noida", "noida"),
    "faridabad": ("faridabad",),
    "mumbai": ("mumbai", "bombay"),
    "pune": ("pune", "pimpri"),
    "hyderabad": ("hyderabad", "secunderabad"),
    "chennai": ("chennai", "madras"),
    "kolkata": ("kolkata", "calcutta"),
    "ahmedabad": ("ahmedabad",),
    "kochi": ("kochi", "cochin"),
    "mysuru": ("mysuru", "mysore"),
    "thiruvananthapuram": ("thiruvananthapuram", "trivandrum"),
    "visakhapatnam": ("visakhapatnam", "vizag"),
    "tiruchirappalli": ("tiruchirappalli", "trichy"),
    "coimbatore": ("coimbatore",),
    "bhubaneswar": ("bhubaneswar",),
    "lucknow": ("lucknow",),
    "jaipur": ("jaipur",),
    "chandigarh": ("chandigarh",),
    "indore": ("indore",),
    "nashik": ("nashik",),
    "surat": ("surat",),
    "agra": ("agra",),
    "guwahati": ("guwahati",),
    "remote": ("remote", "anywhere", "work from home", "wfh", "global", "worldwide"),
}

# A card whose only location is "Remote" is not demonstrably in some other city,
# so it is kept for a city search rather than rejected as a mismatch.
_REMOTE_LOCATION_TOKENS = (
    "remote",
    "anywhere",
    "work from home",
    "wfh",
    "virtual",
    "global",
    "worldwide",
)


def _normalize_location(value: str | None) -> str:
    """Lower-case a location and reduce it to comparable words."""
    text = (value or "").lower()
    text = text.replace("\u2013", " ").replace("\u2014", " ").replace("\u00a0", " ")
    text = re.sub(r"[^a-z0-9\s]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _location_aliases(requested: str) -> tuple[str, ...]:
    """Every spelling that should count as a match for `requested`."""
    key = _normalize_location(requested)
    if not key:
        return ()
    if key in _LOCATION_ALIASES:
        return _LOCATION_ALIASES[key]

    expanded: list[str] = []
    for part in re.split(r"[,\s]+", key):
        if len(part) < 3:
            continue
        expanded.extend(_LOCATION_ALIASES.get(part, (part,)))

    seen: set[str] = set()
    out: list[str] = []
    for token in expanded:
        if token not in seen:
            seen.add(token)
            out.append(token)
    return tuple(out)


def location_matches_requested(requested: str, card_location: str | None) -> bool:
    """Whether `card_location` is a truthful location for a `requested` search.

    Glassdoor's SEO search URLs ignore their own location token and return
    global results, so the parsed card location is the only real location
    signal. A card that names a clearly different place is rejected, and a
    card with no location at all is rejected as well -- the requested location
    is never substituted for the truth.
    """
    truth = _normalize_location(card_location)
    if not truth:
        return False
    if any(token in truth for token in _REMOTE_LOCATION_TOKENS):
        return True

    aliases = _location_aliases(requested)
    if not aliases:
        # Nothing concrete was requested (e.g. an empty location string), so
        # any truthful location the board reports is acceptable.
        return True
    padded = f" {truth} "
    return any(f" {alias} " in padded for alias in aliases)


# Query parameters Glassdoor appends for its own tracking; they do not identify
# the posting and only vary between otherwise identical rows.
_GLASSDOOR_TRACKING_PARAMS = frozenset({
    "ao", "clickSource", "empRs", "from", "guid", "jl", "pos", "p", "r", "ref",
    "s", "src", "t", "utm_campaign", "utm_content", "utm_medium",
    "utm_source", "utm_term", "v",
})


def _canonical_glassdoor_url(href: str, base_url: str) -> str | None:
    """Normalize a card link into a stable job URL, or None if unusable.

    Glassdoor serves the same posting from `.com` and `.co.in`, so the host is
    pinned to one canonical value and tracking parameters are dropped. The
    `/partner/jobListing.htm` redirect carries the posting id in `pos`, which
    would collapse every row onto one URL once tracking parameters are removed;
    such links are rejected instead of being mis-identified as duplicates.
    """
    if not href:
        return None
    if href.startswith("//"):
        href = f"https:{href}"
    elif href.startswith("/"):
        href = urljoin(base_url.rstrip("/") + "/", href)
    if not href.startswith("http"):
        return None

    try:
        parts = urlsplit(href)
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return None
    if parts.path.rstrip("/").endswith("/partner/jobListing.htm"):
        return None

    query = sorted(
        (key, value)
        for key, value in parse_qsl(parts.query, keep_blank_values=False)
        if key.lower() not in _GLASSDOOR_TRACKING_PARAMS
    )
    return urlunsplit(
        ("https", "www.glassdoor.com", parts.path.rstrip("/"), urlencode(query), "")
    )


def _glassdoor_card_identity(
    raw: dict, base_url: str
) -> tuple[str, str | None, str | None]:
    """Return ``(identity_key, job_url, card_id)`` for one raw extracted card.

    This is the single source of truth for "have I already seen this posting?".
    The hierarchy is strongest-first: the Glassdoor posting id (`data-jobid`),
    then the canonical job URL, then the posting's own text when the board gave
    us neither. It reads only what was already extracted from the page -- no
    network call and no database access.
    """
    job_url = _canonical_glassdoor_url(raw.get("href") or "", base_url)
    card_id = (raw.get("job_id") or "").strip() or None
    if card_id:
        return f"id:{card_id}", job_url, card_id
    if job_url:
        return f"url:{job_url}", job_url, card_id
    return (
        "text:%s|%s|%s" % (
            (raw.get("title") or "").strip().lower(),
            (raw.get("company") or "").strip().lower(),
            (raw.get("location") or "").strip().lower(),
        ),
        job_url,
        card_id,
    )


def _glassdoor_new_cards(
    cards: list[dict], base_url: str, seen_keys: set[str]
) -> list[dict]:
    """The subset of `cards` that has not been observed yet, in first-seen order.

    `GLASSDOOR_EXTRACTOR_JS` re-reads the whole document on every call, so a
    "load more" batch hands back the previous batch's cards *as well as* the new
    ones. Folding every batch through one identity set is what makes `unique`,
    `duplicates` and "N new cards" mean the same thing in every run. Repeats are
    dropped here, at the point they are introduced, so nothing downstream ever
    inspects the same posting twice.
    """
    fresh: list[dict] = []
    for raw in cards:
        key, job_url, card_id = _glassdoor_card_identity(raw, base_url)
        if key in seen_keys:
            continue
        seen_keys.add(key)
        resolved = dict(raw)
        resolved["job_url"] = job_url
        resolved["job_id"] = card_id
        fresh.append(resolved)
    return fresh


def _parse_posted_date(text: str) -> str | None:
    """
    Convert Glassdoor's compact/relative age strings to an ISO date.
    Formats seen: "30d+" "1d" "3d" "2h" "Just posted" "Today" "30+ days ago".
    """
    if not text:
        return None
    text = text.lower().strip()
    now = datetime.now(timezone.utc)

    m = re.match(r"^(\d+)\s*d\+?$", text)
    if m:
        return (now - timedelta(days=int(m.group(1)))).strftime("%Y-%m-%d")
    m = re.match(r"^(\d+)\s*h\+?$", text)
    if m:
        return now.strftime("%Y-%m-%d")
    m = re.match(r"^(\d+)\s*m\+?$", text)
    if m:
        return now.strftime("%Y-%m-%d")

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


GLASSDOOR_EXTRACTOR_JS = """
() => {
    const jobs = [];
    const seen = new Set();

    // A real posting card always carries `data-jobid`. Glassdoor nests card
    // markup inside its own wrapper elements, so a class-based selector returns
    // each posting several times (150 nodes for ~30 postings). Anchoring on
    // `data-jobid` and de-duplicating on it inside the page yields exactly one
    // row per posting before anything downstream counts or slices the results.
    const cards = document.querySelectorAll(
        '[data-test="jobListing"][data-jobid], li[data-jobid], article[data-jobid]'
    );

    const text = (el) => (el && el.textContent ? el.textContent.trim() : "");

    for (const card of cards) {
        const jobId = (card.getAttribute("data-jobid") || "").trim();
        if (jobId) {
            if (seen.has(jobId)) continue;
            seen.add(jobId);
        }

        const titleEl = card.querySelector(
            'a[data-test="job-title"], [data-test="job-link"], ' +
            'a[href*="/job-listing/"], a[href*="jl="]'
        );
        if (!titleEl) continue;

        const href = titleEl.getAttribute("href") || "";
        const jlMatch = href.match(/jl=?(\\d+)/);

        // `data-test` attributes are stable across Glassdoor's hashed CSS module
        // class names (`JobCard_location__Ds1fM`), so they are tried first.
        const companyEl = card.querySelector(
            '[data-test="employer-name"], [class*="compactEmployerName"], ' +
            '[class*="EmployerProfile_employerName"]'
        );
        const locationEl = card.querySelector(
            '[data-test="emp-location"], [data-test="location"], ' +
            '[class*="JobCard_location"], [class*="jobLocation"]'
        );
        const dateEl = card.querySelector(
            '[data-test="job-age"], [class*="listingAge"], [class*="listing-age"], time'
        );
        const salaryEl = card.querySelector(
            '[data-test="salaryRange"], [class*="salaryEstimate"], ' +
            '[class*="detailSalary"], [class*="Salary"]'
        );

        const locText = text(locationEl);
        const titleText = text(titleEl);

        jobs.push({
            title:       titleText,
            company:     text(companyEl),
            location:    locText,
            job_id:      jobId || (jlMatch ? jlMatch[1] : "") || null,
            href:        href,
            age_text:    text(dateEl) || null,
            salary_text: text(salaryEl) || null,
            is_remote:   /remote|anywhere|work from home/i.test(locText),
        });
    }
    return jobs;
}
"""


# Markers that identify Cloudflare's interstitial rather than real content.
_GLASSDOOR_CHALLENGE_MARKERS = (
    "just a moment",
    "checking your browser",
    "attention required",
    "access denied",
    "cf-browser-verification",
    "challenge-platform",
    "enable javascript and cookies to continue",
)


def _glassdoor_card_count(page) -> int:
    """Number of posting cards currently in the document."""
    try:
        return page.locator("[data-jobid]").count()
    except Exception:  # noqa: BLE001
        return 0


def _is_challenge_page(page) -> bool:
    """True only when the loaded document is a bot-protection interstitial.

    A marker match alone is not sufficient: Glassdoor's own pages ship a
    JavaScript bundle that contains the string "challenge-platform", so the
    previous check reported a full listing page (150 cards rendered) as blocked
    and discarded a successful scrape. Rendered content outranks every marker.
    """
    if _glassdoor_card_count(page) > 0:
        return False

    try:
        title = (page.title() or "").strip().lower()
    except Exception:  # noqa: BLE001
        return False
    if any(marker in title for marker in _GLASSDOOR_CHALLENGE_MARKERS):
        return True
    # Glassdoor's hard-block page is titled "Security | Glassdoor" and carries no
    # marker, so it is matched exactly. A substring test would misfire on the
    # many "Security Engineer" listings.
    if title in ("security", "security | glassdoor", "glassdoor security check"):
        return True

    try:
        html = (page.content() or "").lower()
    except Exception:  # noqa: BLE001
        return False
    if "cf-browser-verification" in html or "cf-challenge" in html:
        return True
    return "challenge-platform" in html and 'data-test="joblisting"' not in html


def _glassdoor_page_state(page) -> str:
    """Classify the loaded document as `results`, `empty` or `challenge`.

    Distinguishing a search page that genuinely has no postings from a blocked
    one is what keeps `empty` and `failed` honest in the run report.
    """
    if _is_challenge_page(page):
        return "challenge"
    if _glassdoor_card_count(page) > 0:
        return "results"
    try:
        has_search_shell = page.locator(
            '[data-test="jobListing"], [data-test="load-more"], '
            '[data-test="keyword-search-input"], [data-test="search-bar"], '
            '[data-test="expanded-search-container"]'
        ).count() > 0
    except Exception:  # noqa: BLE001
        has_search_shell = False
    return "empty" if has_search_shell else "challenge"


# Page states that may be reported as a successful scrape. Anything else is a
# failure. A board that is blocked has no postings for the same reason a board
# with no postings has none, but only one of those is a healthy run, so the
# distinction has to be carried in the error rather than in an empty list.
_GLASSDOOR_OK_PAGE_STATES = frozenset({"results", "empty"})


def _glassdoor_state_outcome(page_state: str) -> str | None:
    """The failure reason for `page_state`, or None when it is safe to report.

    ``results`` and ``empty`` are the only states that may be reported as a
    successful scrape -- and ``empty`` is only reached when a real search page
    rendered, so "the board had nothing" stays distinguishable from "the board
    blocked us". ``challenge`` (and any state a future change might introduce)
    is a failure, so this fails closed by construction.
    """
    if page_state in _GLASSDOOR_OK_PAGE_STATES:
        return None
    return "bot-protection challenge / unrendered results page"


def _wait_out_challenge(page, timeout_s: float = 12.0, poll_s: float = 1.5) -> bool:
    """Wait for a client-side bot-protection interstitial to clear itself.

    Cloudflare's interstitial resolves in the already-loaded document, so the
    page is polled instead of re-requested. Returns True once the interstitial is
    gone and real content is present.
    """
    waited = 0.0
    while waited < timeout_s:
        if not _is_challenge_page(page):
            return True
        try:
            page.wait_for_timeout(int(poll_s * 1000))
        except Exception:  # noqa: BLE001
            return False
        waited += poll_s
    return not _is_challenge_page(page)


def _open_glassdoor_page(
    page,
    url: str,
    attempts: int = GLASSDOOR_MAX_ATTEMPTS,
    stats: dict | None = None,
):
    """Navigate to `url`, tolerating Cloudflare's intermittent interstitial.

    Glassdoor's edge sits in front of Cloudflare and answers a large share of
    requests with a `403`/interstitial even from a real browser, so the first
    non-200 is not treated as terminal. The challenge is re-checked in the same
    document (Chromium runs the interstitial's JavaScript when given a moment)
    and only re-navigated when it does not clear, keeping retries bounded to
    `attempts` for the whole scrape.

    Returns `(ok, error)`. `ok` means the listing page is loaded -- either by a
    clean navigation, or because the interstitial cleared itself in-place -- and
    the caller should extract from the current document.
    """
    last_error: str | None = None

    for attempt in range(1, attempts + 1):
        if stats is not None:
            stats["navigations"] = stats.get("navigations", 0) + 1
        try:
            res = page.goto(url, timeout=45000, wait_until="domcontentloaded")
        except Exception as nav_err:  # noqa: BLE001
            last_error = f"navigation error: {nav_err}"
        else:
            status = res.status if res else None
            if status in (200, 301, 302):
                # A 200 can still be the interstitial, so settle and re-check.
                page.wait_for_timeout(1500)
                if not _is_challenge_page(page):
                    return True, None
                last_error = f"HTTP {status} bot-protection challenge"
            else:
                last_error = f"HTTP {status} (bot protection)"

        # The interstitial is client-side: Chromium runs the challenge script and
        # then lands on the real page without a fresh request. Give it that chance
        # before re-navigating, which would only draw another challenge.
        if attempt < attempts:
            if stats is not None:
                stats["challenge_waits"] = stats.get("challenge_waits", 0) + 1
            if _wait_out_challenge(page):
                print("[Glassdoor-PW] bot-protection challenge cleared in-page")
                return True, None
            backoff = 2.0 * attempt
            if stats is not None:
                stats["retries"] = stats.get("retries", 0) + 1
            print(
                f"[Glassdoor-PW] attempt {attempt}/{attempts} failed "
                f"({last_error}); retrying in {backoff:.0f}s"
            )
            time.sleep(backoff)

    return False, last_error


# Country-appropriate locale/timezone for the browser context, so the request
# fingerprint matches the origin actually being queried.
_LOCALE_PROFILES: dict[str, tuple[str, str]] = {
    "india": ("en-IN", "Asia/Kolkata"),
    "uk": ("en-GB", "Europe/London"),
    "canada": ("en-CA", "America/Toronto"),
    "australia": ("en-AU", "Australia/Sydney"),
    "usa": ("en-US", "America/New_York"),
}


def _locale_profile(country_indeed: str | None) -> tuple[str, str]:
    return _LOCALE_PROFILES.get((country_indeed or "").lower(), ("en-US", "America/New_York"))


def scrape_glassdoor_playwright(
    keyword: str,
    location: str,
    results_wanted: int = 30,
    hours_old: int = HOURS_OLD,
    country_indeed: str | None = None,
) -> tuple[list[dict], str | None, dict]:
    """
    Playwright-based Glassdoor scraper.

    Request budget per scrape: one browser, one context, one page, at most
    `GLASSDOOR_MAX_ATTEMPTS` navigations, and at most `GLASSDOOR_MAX_LOAD_MORE`
    "load more" fetches (and only while each one still yields new postings).

    Returns `(jobs, error, stats)`. `error` is None on success (including a
    legitimate zero-result page) and a short reason string when the board could
    not be reached. Returning the reason -- rather than an empty list -- is what
    lets the Node layer distinguish "no listings" from "blocked".
    """
    stats: dict = {
        "browser_launches": 0,
        "contexts": 0,
        "pages": 0,
        "navigations": 0,
        "retries": 0,
        "challenge_waits": 0,
        "load_more_fetches": 0,
        "raw_cards": 0,
        "unique_cards": 0,
        "examined": 0,
        "duplicates": 0,
    }

    try:
        from playwright.sync_api import sync_playwright
        from playwright_stealth import Stealth
    except ImportError as exc:
        return [], f"playwright/playwright-stealth not installed ({exc})", stats

    base_url = glassdoor_base_url(country_indeed)
    locale, timezone_id = _locale_profile(country_indeed)
    all_cards: list[dict] = []
    # One identity set for the whole scrape. The extractor re-reads the whole
    # document each call, so this is what stops a later "load more" batch from
    # re-counting cards an earlier batch already produced.
    seen_keys: set[str] = set()
    raw_extracted = 0
    last_error: str | None = None
    page_state = "challenge"

    print(
        f"[Glassdoor-PW] keyword='{keyword}' location='{location}' "
        f"country='{country_indeed or 'unset'}' origin='{base_url}'"
    )

    try:
        with Stealth().use_sync(sync_playwright()) as p:
            browser = p.chromium.launch(headless=True)
            stats["browser_launches"] += 1
            # A realistic context (locale, timezone, viewport) matches the
            # profile a headless browser otherwise gives away, and must agree
            # with the country-specific origin being queried.
            context = browser.new_context(
                locale=locale,
                timezone_id=timezone_id,
                viewport={"width": 1440, "height": 900},
            )
            stats["contexts"] += 1
            page = context.new_page()
            stats["pages"] += 1

            url = _build_glassdoor_url(keyword, location, 1, base_url)
            opened, nav_error = _open_glassdoor_page(page, url, stats=stats)
            if not opened:
                last_error = nav_error
            else:
                try:
                    page.wait_for_selector("[data-jobid]", timeout=10000)
                except Exception:  # noqa: BLE001
                    pass  # a legitimate zero-result page has no cards

                page_state = _glassdoor_page_state(page)
                if page_state == "results":
                    batch = page.evaluate(GLASSDOOR_EXTRACTOR_JS)
                    raw_extracted += len(batch)
                    all_cards.extend(
                        _glassdoor_new_cards(batch, base_url, seen_keys)
                    )
                elif page_state == "empty":
                    print("[Glassdoor-PW] search page loaded with 0 postings")

                # A `challenge` page is NOT a zero-result page, and it must never
                # be reported as one. The `wait_for_selector` above gives the
                # interstitial time to replace the document, so a page that
                # cleared `_open_glassdoor_page` can still be blocked by the time
                # it is classified here. `_glassdoor_state_outcome` fails closed,
                # keeping the run report from claiming the board had nothing to
                # show when it actually served a bot-protection interstitial.
                state_error = _glassdoor_state_outcome(page_state)
                if state_error is not None:
                    last_error = state_error
                    print(
                        f"[Glassdoor-PW] results page never rendered "
                        f"(state={page_state})",
                        file=sys.stderr,
                    )

                # Paginate only when more jobs are still needed, only while a
                # "load more" control exists, and only while each fetch adds new
                # postings -- otherwise a repeated fetch would spin forever.
                loads = 0
                previous_unique = 0
                while (
                    page_state == "results"
                    and loads < GLASSDOOR_MAX_LOAD_MORE
                ):
                    # Every entry in `all_cards` is a distinct posting, so its
                    # length is the true unique count.
                    current_unique = len(all_cards)
                    if current_unique >= results_wanted or current_unique == previous_unique:
                        break
                    previous_unique = current_unique

                    try:
                        has_load_more = page.locator(
                            '[data-test="load-more"]'
                        ).count() > 0
                    except Exception:  # noqa: BLE001
                        has_load_more = False
                    if not has_load_more:
                        break

                    stats["load_more_fetches"] += 1
                    loads += 1
                    try:
                        page.locator('[data-test="load-more"]').first.click(timeout=8000)
                    except Exception as load_err:  # noqa: BLE001
                        print(f"[Glassdoor-PW] load-more failed: {load_err}")
                        break
                    try:
                        page.wait_for_function(
                            "n => document.querySelectorAll('[data-jobid]').length > n",
                            arg=page.locator("[data-jobid]").count(),
                            timeout=10000,
                        )
                    except Exception:  # noqa: BLE001
                        pass
                    # The extractor returns the whole document again, so only the
                    # cards whose identity is new are appended here.
                    batch = page.evaluate(GLASSDOOR_EXTRACTOR_JS)
                    raw_extracted += len(batch)
                    fresh = _glassdoor_new_cards(batch, base_url, seen_keys)
                    all_cards.extend(fresh)
                    print(f"[Glassdoor-PW] load-more #{loads}: {len(fresh)} new cards")
                    if not fresh:
                        # A batch that adds nothing will not add anything on the
                        # next one either; stop instead of spending the budget.
                        break

            browser.close()
    except Exception as exc:  # noqa: BLE001
        return [], f"browser error: {exc}", stats

    # `raw` is everything the extractor handed back, including postings a later
    # "load more" batch re-reported; `unique` is what survived identity folding.
    # The two always reconcile as raw == unique + duplicates.
    stats["raw_cards"] = raw_extracted
    stats["duplicates"] = raw_extracted - len(all_cards)
    stats["unique_cards"] = len(all_cards)

    cutoff_days = max(1, hours_old // 24)
    cutoff = datetime.now(timezone.utc) - timedelta(days=cutoff_days)
    normalized: list[dict] = []
    rejects: dict[str, int] = {}

    def reject(reason: str) -> None:
        rejects[reason] = rejects.get(reason, 0) + 1

    # Identity was already resolved for every card as it was extracted, so the
    # whole page is described rather than only the cards that happened to be
    # inspected before the limit was hit. The result limit therefore applies to
    # distinct postings: previously the raw list was sliced first, which meant a
    # 5-job request could inspect five copies of one posting and emit one row.
    for raw in all_cards:
        if len(normalized) >= results_wanted:
            break
        stats["examined"] = stats.get("examined", 0) + 1

        job_url = raw.get("job_url")
        card_id = raw.get("job_id")

        if not job_url:
            reject("no_canonical_url")
            continue

        title = raw["title"]
        company = raw["company"]
        card_location = raw["location"]
        if not title or not company:
            reject("missing_title_or_company")
            continue

        # Glassdoor's SEO URLs ignore their own location token, so the parsed
        # card location is the only truthful signal. It is never replaced with
        # the requested location.
        if not location_matches_requested(location, card_location):
            reject("location_mismatch")
            continue

        date_str = _parse_posted_date(raw["age_text"] or "")
        if not date_str:
            reject("missing_date")  # board gave no usable age signal
            continue

        date_obj = datetime.strptime(date_str, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        if date_obj < cutoff:
            reject("stale")
            continue

        normalized.append({
            "id":          card_id or None,
            "site":        "glassdoor",
            "title":       title,
            "company":     company,
            "location":    card_location,
            "job_url":     job_url,
            "job_url_direct": None,
            "date_posted": f"{date_str}T00:00:00.000Z",
            "description": f"{title} at {company}",
            "is_remote":   bool(raw["is_remote"]),
            "job_type":    "internship" if "intern" in title.lower() else "fulltime",
            "salary_source": raw["salary_text"],
        })

    stats["valid"] = len(normalized)
    stats["rejected"] = rejects
    stats["page_state"] = page_state

    print(
        f"[Glassdoor-PW] {stats['raw_cards']} cards -> {stats['unique_cards']} unique "
        f"-> {len(normalized)} valid (state={page_state}"
        + (f", rejected={rejects}" if rejects else "")
        + ")"
    )
    if last_error:
        return normalized, last_error, stats
    return normalized, None, stats


# ─────────────────────────────────────────────────────────────────────────────
# Date normalization
# ─────────────────────────────────────────────────────────────────────────────

def to_utc_iso_z(value) -> str | None:
    """
    Serialize any JobSpy date representation as an explicit UTC ISO-8601 string.

    JobSpy yields `pandas.Timestamp` (or `datetime`/`date`) for `date_posted`.
    Naive values are board-local midnight and are normalized to UTC midnight so
    the Node side reads the same instant regardless of server timezone.
    """
    if value is None or value == "":
        return None

    # pandas Timestamp exposes .to_pydatetime(); handle it without importing pandas.
    if hasattr(value, "to_pydatetime"):
        value = value.to_pydatetime()

    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    if isinstance(value, date_cls):
        return datetime(value.year, value.month, value.day, tzinfo=timezone.utc).strftime(
            "%Y-%m-%dT%H:%M:%S.000Z"
        )

    text = str(value).strip()
    if not text:
        return None

    # Already carries a zone designator.
    if text.endswith("Z") or text.endswith("z") or re.search(r"[+-]\d{2}:?\d{2}$", text):
        try:
            return datetime.fromisoformat(text.replace("Z", "+00:00")).astimezone(
                timezone.utc
            ).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        except ValueError:
            return None

    for fmt in ("%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
        try:
            parsed = datetime.strptime(text, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        return parsed.strftime("%Y-%m-%dT%H:%M:%S.000Z")

    return None


# ─────────────────────────────────────────────────────────────────────────────
# Country resolution for Indeed
# ─────────────────────────────────────────────────────────────────────────────

COUNTRY_ALIASES = {
    "united states": "usa", "usa": "usa", "us": "usa",
    "united kingdom": "uk", "uk": "uk", "gb": "uk",
    "uae": "united arab emirates", "united arab emirates": "united arab emirates",
    "south korea": "south korea", "south africa": "south africa",
    "saudi arabia": "saudi arabia", "hong kong": "hong kong",
    "new zealand": "new zealand", "costa rica": "costa rica",
    "delhi ncr": "india", "delhi": "india", "new delhi": "india",
    "gurugram": "india", "gurgaon": "india", "noida": "india",
    "greater noida": "india", "faridabad": "india", "ghaziabad": "india",
    "bangalore": "india", "bengaluru": "india", "mumbai": "india",
    "pune": "india", "hyderabad": "india", "chennai": "india",
    "kolkata": "india", "ahmedabad": "india", "jaipur": "india",
    "lucknow": "india", "chandigarh": "india",
}

SUPPORTED_COUNTRIES = (
    "argentina", "australia", "austria", "bahrain", "belgium", "brazil",
    "canada", "chile", "china", "colombia", "costa rica", "czech republic",
    "denmark", "ecuador", "egypt", "finland", "france", "germany", "greece",
    "hong kong", "hungary", "india", "indonesia", "ireland", "israel", "italy",
    "japan", "kuwait", "luxembourg", "malaysia", "mexico", "morocco",
    "netherlands", "new zealand", "nigeria", "norway", "oman", "pakistan",
    "panama", "peru", "philippines", "poland", "portugal", "qatar", "romania",
    "russia", "saudi arabia", "singapore", "south africa", "south korea",
    "spain", "sweden", "switzerland", "taiwan", "thailand", "turkey",
    "ukraine", "united arab emirates", "uk", "usa", "venezuela", "vietnam",
)


def resolve_indeed_country(location: str) -> str:
    """Map a human location to the `country_indeed` token Indeed's API expects."""
    loc = location.lower().strip()

    for alias, mapped in COUNTRY_ALIASES.items():
        if alias in loc:
            return mapped

    for country in SUPPORTED_COUNTRIES:
        if country in loc or country.replace(" ", "") in loc:
            return country

    print(
        f"[JobSpy Python Warning] Could not resolve country_indeed for "
        f"location '{location}'. Defaulting to 'india'.",
        file=sys.stderr,
    )
    return "india"


# ─────────────────────────────────────────────────────────────────────────────
# Per-site scraping
# ─────────────────────────────────────────────────────────────────────────────

class WarningCollector(logging.Handler):
    """
    Captures warnings/errors raised by the jobspy logger for the run report.

    JobSpy swallows per-board HTTP failures internally and simply returns an
    empty frame (ZipRecruiter, for example, logs a 403 and yields 0 rows). The
    logger name carries the board, so these messages are recorded per site and
    used to upgrade a board's status from "empty" to "failed" with its real
    reason — otherwise a 403 is indistinguishable from a board with no
    listings today.
    """

    # JobSpy names its per-board loggers "JobSpy:<Board>".
    _LOGGER_SITE = {
        "jobspy:indeed": "indeed",
        "jobspy:linkedin": "linkedin",
        "jobspy:linkedin:": "linkedin",
        "jobspy:ziprecruiter": "zip_recruiter",
        "jobspy:glassdoor": "glassdoor",
        "jobspy:google": "google",
        "jobspy:bayt": "bayt",
        "jobspy:naukri": "naukri",
        "jobspy:bdjobs": "bdjobs",
    }

    def __init__(self) -> None:
        super().__init__()
        self.messages: list[str] = []
        self.by_site: dict[str, list[str]] = {}

    @classmethod
    def site_for_logger(cls, logger_name: str) -> str | None:
        normalized = logger_name.strip().lower()
        for prefix, site in cls._LOGGER_SITE.items():
            if normalized == prefix or normalized.startswith(prefix):
                return site
        return None

    def emit(self, record: logging.LogRecord) -> None:
        if record.levelno < logging.WARNING:
            return
        try:
            message = record.getMessage()
        except Exception:  # noqa: BLE001
            message = str(record.msg)
        self.messages.append(f"[{record.levelname}] {record.name}: {message}")
        site = self.site_for_logger(record.name)
        if site is not None:
            self.by_site.setdefault(site, []).append(message)


# Logger names JobSpy derives per board: `site.value.capitalize()`, with an
# explicit fix-up for zip_recruiter.
_LOGGER_NAMES = {
    "indeed": "JobSpy:Indeed",
    "linkedin": "JobSpy:Linkedin",
    "zip_recruiter": "JobSpy:ZipRecruiter",
    "glassdoor": "JobSpy:Glassdoor",
    "google": "JobSpy:Google",
    "bayt": "JobSpy:Bayt",
    "naukri": "JobSpy:Naukri",
    "bdjobs": "JobSpy:BdJobs",
}


def attach_warning_collector(site: str, collector: WarningCollector) -> None:
    """
    Make one board's log records reach `collector`.

    JobSpy builds its per-board loggers with `propagate = False`, so attaching a
    handler to the root logger (the obvious approach) never sees them and a
    board-level 403 is lost. Re-enabling propagation for the board about to be
    scraped is the least invasive fix: JobSpy keeps its own console handler, so
    stdout output is unchanged.
    """
    name = _LOGGER_NAMES.get(site)
    if not name:
        return
    logging.getLogger(name).propagate = True


def scrape_one_site(
    site: str,
    keywords: str,
    location: str,
    results_wanted: int,
    country_indeed: str,
) -> tuple[list[dict], str | None]:
    """
    Scrape exactly one board. Returns (jobs, error).

    Called once per site so that a single failure is contained. Passing several
    sites to `scrape_jobs` would let one raising board discard all the others.
    """
    from jobspy import scrape_jobs

    try:
        df = scrape_jobs(
            site_name=[site],
            search_term=keywords,
            location=location,
            results_wanted=results_wanted,
            hours_old=HOURS_OLD,
            country_indeed=country_indeed,
        )
    except Exception as exc:  # noqa: BLE001
        return [], f"{type(exc).__name__}: {exc}"

    if df is None or len(df) == 0:
        return [], None

    # date_format="iso" is required: without it pandas serialises Timestamp
    # columns as epoch milliseconds, and every row is then rejected downstream
    # for having no usable posted date.
    records = json.loads(df.to_json(orient="records", date_format="iso"))
    cleaned: list[dict] = []
    for record in records:
        job: dict = dict(record)
        job["date_posted"] = to_utc_iso_z(record.get("date_posted"))
        # Guarantee source attribution: the board that produced the row owns it.
        job["site"] = site
        cleaned.append(job)
    return cleaned, None


# ─────────────────────────────────────────────────────────────────────────────
# Main
# ─────────────────────────────────────────────────────────────────────────────

def main() -> int:
    parser = argparse.ArgumentParser(description="JobSpy crawl worker")
    parser.add_argument("--keywords", type=str, default="software engineer", help="Search keywords")
    parser.add_argument("--location", type=str, default="India", help="Search location")
    parser.add_argument("--results-wanted", type=int, default=100, help="Number of results to fetch")
    parser.add_argument(
        "--sites",
        type=str,
        default="indeed,linkedin,zip_recruiter",
        help="Comma separated sites",
    )
    parser.add_argument("--output", type=str, default="jobspy_output.json", help="JSON output path")
    args = parser.parse_args()

    requested_sites: list[str] = []
    for raw_site in args.sites.split(","):
        name = raw_site.strip().lower()
        if name and name not in requested_sites:
            requested_sites.append(name)

    warnings = WarningCollector()
    logging.getLogger().addHandler(warnings)
    logging.captureWarnings(True)

    print("[JobSpy Python] Starting crawl:")
    print(f"  Keywords       : {args.keywords}")
    print(f"  Location       : {args.location}")
    print(f"  Results Wanted : {args.results_wanted}")
    print(f"  Target Sites   : {requested_sites}")
    print(f"  Output File    : {args.output}")

    # ── Split requested sites into scrapable vs. unimplemented ────────────
    unsupported = [s for s in requested_sites if s not in SUPPORTED_JOBSPY_SITES]
    scrapable = [s for s in requested_sites if s in SUPPORTED_JOBSPY_SITES]

    if unsupported:
        print(
            f"[JobSpy Python Warning] Unsupported site(s) for the pinned JobSpy "
            f"release, skipping: {', '.join(unsupported)}. "
            f"Supported: {', '.join(SUPPORTED_JOBSPY_SITES)}",
            file=sys.stderr,
        )

    if not scrapable:
        print(
            f"[JobSpy Python Error] No supported site in {requested_sites}.",
            file=sys.stderr,
        )

    country_indeed = resolve_indeed_country(args.location)

    site_results: list[dict] = []
    all_jobs: list[dict] = []

    # Transient-failure retry (site-level). CI evidence: a board can block a
    # single keyword scrape (empty result + captured warning, upstream 429
    # pattern) even though the same board succeeds for other keywords. One
    # bounded retry after a backoff delay recovers those; a board that is
    # genuinely rate-limiting fails again and is reported honestly. Glassdoor
    # already retries internally (GLASSDOOR_MAX_ATTEMPTS) and gets a single
    # attempt here. Bounded `for` loop — never an unbounded retry loop.
    SITE_RETRY_MAX = 1
    SITE_RETRY_DELAY_S = 45.0

    for site in scrapable:
        print(f"\n[JobSpy Python] --- scraping site: {site} ---")
        attach_warning_collector(site, warnings)

        max_site_attempts = 1 if site == "glassdoor" else SITE_RETRY_MAX + 1
        for site_attempt in range(1, max_site_attempts + 1):
            if site == "glassdoor":
                # Glassdoor's built-in scraper cannot be used: its location
                # resolver (findPopularLocationAjax.htm) now 404s and its GraphQL
                # endpoint answers 403. Use the Playwright path instead.
                jobs, error, gd_stats = scrape_glassdoor_playwright(
                    keyword=args.keywords,
                    location=args.location,
                    results_wanted=args.results_wanted,
                    hours_old=HOURS_OLD,
                    country_indeed=country_indeed,
                )
            else:
                jobs, error = scrape_one_site(
                    site=site,
                    keywords=args.keywords,
                    location=args.location,
                    results_wanted=args.results_wanted,
                    country_indeed=country_indeed,
                )
                gd_stats = {}

            if not error and not jobs:
                # A board can report zero rows because it was blocked rather than
                # because it has none. JobSpy logs that failure without raising, so
                # recover the reason from the captured log instead of reporting a
                # misleading "empty".
                board_errors = warnings.by_site.get(site) or []
                if board_errors:
                    error = board_errors[-1].strip().splitlines()[0][:300]
                    print(
                        f"[JobSpy Python] site {site} logged a failure and returned 0 results.",
                        file=sys.stderr,
                    )

            if not error or site_attempt >= max_site_attempts:
                break

            print(
                f"[JobSpy Python] site {site} failed (attempt {site_attempt}/{max_site_attempts}), "
                f"retrying in {SITE_RETRY_DELAY_S:.0f}s: {error[:160]}",
                file=sys.stderr,
            )
            time.sleep(SITE_RETRY_DELAY_S)

        if not error and not jobs:
            # A board can report zero rows because it was blocked rather than
            # because it has none. JobSpy logs that failure without raising, so
            # recover the reason from the captured log instead of reporting a
            # misleading "empty".
            board_errors = warnings.by_site.get(site) or []
            if board_errors:
                error = board_errors[-1].strip().splitlines()[0][:300]
                print(
                    f"[JobSpy Python] site {site} logged a failure and returned 0 results.",
                    file=sys.stderr,
                )

        status = "failed" if error else ("ok" if jobs else "empty")
        entry = {
            "site": site,
            "status": status,
            "raw_count": len(jobs),
            "error": error,
        }
        # Card-level accounting so a thin result set can be told apart from a
        # board that only ever had thin results, and so the request cost of a
        # scrape stays visible in the run report.
        if gd_stats:
            entry["cards"] = {
                "raw": gd_stats.get("raw_cards", 0),
                "unique": gd_stats.get("unique_cards", 0),
                "examined": gd_stats.get("examined", 0),
                "valid": gd_stats.get("valid", 0),
                "duplicates": gd_stats.get("duplicates", 0),
                "rejected": gd_stats.get("rejected", {}),
            }
            entry["requests"] = {
                "browser_launches": gd_stats.get("browser_launches", 0),
                "contexts": gd_stats.get("contexts", 0),
                "pages": gd_stats.get("pages", 0),
                "navigations": gd_stats.get("navigations", 0),
                "retries": gd_stats.get("retries", 0),
                "challenge_waits": gd_stats.get("challenge_waits", 0),
                "load_more_fetches": gd_stats.get("load_more_fetches", 0),
            }
            if gd_stats.get("page_state"):
                entry["page_state"] = gd_stats["page_state"]
        if error:
            entry["error_code"] = "SITE_FAILED"
            print(f"[JobSpy Python] site {site} FAILED: {error}", file=sys.stderr)
        elif not jobs:
            note = KNOWN_EMPTY_SITES.get(site)
            entry["note"] = note
            if note:
                print(f"[JobSpy Python Warning] site {site}: {note}", file=sys.stderr)
            else:
                print(f"[JobSpy Python] site {site} returned 0 results (no error raised).")
        else:
            print(f"[JobSpy Python] site {site} returned {len(jobs)} raw jobs.")

        site_results.append(entry)
        all_jobs.extend(jobs)

    for site in unsupported:
        site_results.append({
            "site": site,
            "status": "unsupported",
            "raw_count": 0,
            "error": "not implemented by the pinned python-jobspy release",
            "error_code": "SITE_FAILED",
        })

    # ── Validation & freshness ────────────────────────────────────────────
    cutoff_date = datetime.now(timezone.utc) - timedelta(days=FRESHNESS_DAYS)
    validated: list[dict] = []
    skipped = {
        "invalid_title": 0,
        "invalid_company": 0,
        "missing_site": 0,
        "missing_date": 0,
        "invalid_date": 0,
        "expired": 0,
    }
    accepted_per_site: dict[str, int] = {}

    for job in all_jobs:
        title = (job.get("title") or "").strip()
        company = (job.get("company") or "").strip()
        site = (job.get("site") or "").strip().lower()

        if not title:
            skipped["invalid_title"] += 1
            continue
        if not company:
            skipped["invalid_company"] += 1
            continue
        if not site:
            skipped["missing_site"] += 1
            continue

        iso_date = to_utc_iso_z(job.get("date_posted"))
        if not iso_date:
            # Distinguish "board gave no date" from "board gave an unparseable one".
            if job.get("date_posted"):
                skipped["invalid_date"] += 1
            else:
                skipped["missing_date"] += 1
            continue

        posted = datetime.strptime(iso_date, "%Y-%m-%dT%H:%M:%S.000Z").replace(tzinfo=timezone.utc)
        if posted < cutoff_date:
            skipped["expired"] += 1
            continue

        job["date_posted"] = iso_date
        validated.append(job)
        accepted_per_site[site] = accepted_per_site.get(site, 0) + 1

    for entry in site_results:
        entry["accepted_count"] = accepted_per_site.get(entry["site"], 0)

    rejected_total = sum(skipped.values())
    print("\n[JobSpy Python] Validation Summary:")
    print(f"  Accepted (< {FRESHNESS_DAYS} days) : {len(validated)}")
    print(f"  Rejected (Expired)   : {skipped['expired']}")
    print(f"  Rejected (No Title)  : {skipped['invalid_title']}")
    print(f"  Rejected (No Company): {skipped['invalid_company']}")
    print(f"  Rejected (No Site)   : {skipped['missing_site']}")
    print(f"  Rejected (No Date)   : {skipped['missing_date']}")
    print(f"  Rejected (Bad Date)  : {skipped['invalid_date']}")
    print(f"  Rejected (Total)     : {rejected_total}")

    payload = {
        "metadata": {
            "keywords":          args.keywords,
            "location":          args.location,
            "sites":             requested_sites,
            "results_requested": args.results_wanted,
            "total_raw_fetched": len(all_jobs),
            "accepted_count":    len(validated),
            "rejected_count":    rejected_total,
            "expired_count":     skipped["expired"],
            "invalid_title_count":   skipped["invalid_title"],
            "invalid_company_count": skipped["invalid_company"],
            "invalid_site_count":    skipped["missing_site"],
            "missing_date_count":    skipped["missing_date"],
            "invalid_date_count":    skipped["invalid_date"],
            "country_indeed":    country_indeed,
            "site_results":      site_results,
            "unsupported_sites": unsupported,
            "all_sites_empty":   len(validated) == 0,
            "portal_errors":     warnings.messages,
        },
        "jobs": validated,
    }

    try:
        parent = os.path.dirname(args.output)
        if parent:
            os.makedirs(parent, exist_ok=True)
        with open(args.output, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, indent=2, ensure_ascii=False, default=str)
        print(f"[JobSpy Python] Validated jobs saved to: {args.output}")
    except Exception as exc:  # noqa: BLE001
        print(f"[JobSpy Python Error] Failed writing output file: {exc}", file=sys.stderr)
        return 2

    # Exit 0 whenever a well-formed payload was produced: the per-site statuses
    # above carry the diagnostic detail, and the Node layer decides the verdict
    # from them. A non-zero exit would discard that report.
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except ImportError as exc:
        print(
            f"[JobSpy Python Error] JOBSPY_NOT_INSTALLED: {exc}\n"
            f"Run `npm run jobspy:setup` to provision .venv-jobspy with the pinned "
            f"dependencies from scripts/crawler/jobspy_requirements.txt.",
            file=sys.stderr,
        )
        sys.exit(3)
