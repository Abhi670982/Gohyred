"""
Assertion driver for the Glassdoor scraper's pure logic.

Emits a single JSON object on stdout so the TypeScript test can assert on
individual values; run via `tests/unit/glassdoor-scraper.test.ts`. Uses only the
standard library, so no Python test dependency is introduced.

Two kinds of coverage live here:

1. Pure helpers (URL building, canonicalisation, location truth, age parsing,
   identity keys, batch folding) -- values are computed by the scraper module
   and asserted in TypeScript.

2. Control-flow regressions via a scripted fake Playwright page. The fake page
   answers exactly the calls `scrape_glassdoor_playwright` makes (`goto`,
   `wait_for_selector`, `locator(...).count()`, `evaluate`,
   `wait_for_function`, `wait_for_timeout`) and lets each scenario script the
   document: what status the navigation returns, whether the served document is
   a Cloudflare interstitial or a listing page, and which cards a "load more"
   click appends. Each scenario calls the real `scrape_glassdoor_playwright`
   (its Playwright imports are shadowed in `sys.modules` for the duration), so
   the challenge -> FAILED propagation and the load-more accounting run as code,
   not as source-text matches. Only the page-side `GLASSDOOR_EXTRACTOR_JS`
   cannot run here (it executes inside the browser); the fake `evaluate`
   reproduces its output contract -- one row per `data-jobid` card, deduped
   within the page -- which is the boundary the Python side consumes.
"""

import contextlib
import io
import json
import os
import re
import sys
import time
import types
from datetime import datetime, timedelta, timezone

sys.path.insert(
    0,
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "scripts", "crawler"),
)

import jobspy_crawler as jc  # noqa: E402

BASE_IN = "https://www.glassdoor.co.in/"

out = {}

# Country -> origin. Glassdoor serves each country from its own domain; using
# the US origin for an Indian search is what produced US-only listings.
out["country_origins"] = {
    "india": jc.glassdoor_base_url("india"),
    "usa": jc.glassdoor_base_url("usa"),
    "uk": jc.glassdoor_base_url("uk"),
    "canada": jc.glassdoor_base_url("canada"),
    "unknown": jc.glassdoor_base_url("atlantis"),
    "none": jc.glassdoor_base_url(None),
}

# The built search URL must carry the resolved origin, not a hardcoded one.
out["search_urls"] = {
    "in_gurgaon": jc._build_glassdoor_url("Software", "Gurgaon", 1, BASE_IN),
    "us_gurugram": jc._build_glassdoor_url("Software", "Gurugram", 1, "https://www.glassdoor.com/"),
    "page2": jc._build_glassdoor_url("Software", "Gurgaon", 2, BASE_IN),
}

# Canonical identity: tracking parameters dropped, host pinned, trailing slash
# removed, and redirect links that would collapse onto one URL rejected.
out["canonical"] = {
    "tracking_stripped": jc._canonical_glassdoor_url(
        "https://www.glassdoor.co.in/job-listing/x-acme-JV_KO0,1.htm?jl=123&pos=7&src=GD_JOB_AD",
        BASE_IN,
    ),
    "relative": jc._canonical_glassdoor_url("/Job/a-b.htm", BASE_IN),
    "protocol_relative": jc._canonical_glassdoor_url("//www.glassdoor.com/Job/a.htm", BASE_IN),
    "trailing_slash": jc._canonical_glassdoor_url("https://www.glassdoor.com/Job/a.htm/", BASE_IN),
    "partner_redirect": jc._canonical_glassdoor_url(
        "https://www.glassdoor.com/partner/jobListing.htm?pos=1", BASE_IN
    ),
    "empty": jc._canonical_glassdoor_url("", BASE_IN),
    "javascript": jc._canonical_glassdoor_url("javascript:void(0)", BASE_IN),
    "id_survives_when_sole_identity": jc._canonical_glassdoor_url(
        "https://www.glassdoor.co.in/job-listing/y-JV_KO0,1.htm?jl=999", BASE_IN
    ),
}

# Location truth: the requested location is never substituted for the parsed one,
# and common spelling differences are not treated as mismatches.
location_cases = [
    ("gurgaon<-gurugram", "Gurgaon", "Gurugram, Haryana"),
    ("gurugram<-gurgaon", "Gurugram", "Gurgaon"),
    ("gurugram<-tempe", "Gurugram", "Tempe, AZ"),
    ("gurugram<-monterey", "Gurugram", "Monterey, CA"),
    ("bangalore<-bengaluru", "Bangalore", "Bengaluru, Karnataka"),
    ("bengaluru<-pune", "Bengaluru", "Pune, Maharashtra"),
    ("gurugram<-empty", "Gurugram", ""),
    ("gurugram<-none", "Gurugram", None),
    ("gurugram<-remote", "Gurugram", "Remote"),
    ("gurugram<-burgundy", "Gurgaon", "Burgundy, France"),
    ("hyderabad", "Hyderabad", "Hyderabad, Telangana"),
    ("delhi_ncr<-gurugram", "Delhi NCR", "Gurugram, Haryana"),
    ("india<-remote", "India", "Remote"),
    ("india<-tempe", "India", "Tempe, AZ"),
    ("mumbai", "Mumbai", "Mumbai, Maharashtra, India"),
    ("case_insensitive", "GURGAON", "Gurugram, Haryana"),
    ("faridabad<-haryana", "Faridabad", "Faridabad, Haryana"),
    ("delhi_ncr<-faridabad", "Delhi NCR", "Faridabad, Haryana"),
]
out["location_matches"] = {
    name: jc.location_matches_requested(req, got) for name, req, got in location_cases
}
out["location_aliases"] = {
    "gurgaon": list(jc._location_aliases("Gurgaon")),
    "bangalore": list(jc._location_aliases("Bangalore")),
    "gurgaon_haryana": list(jc._location_aliases("Gurgaon, Haryana")),
    "faridabad": list(jc._location_aliases("Faridabad")),
    "delhi_ncr": list(jc._location_aliases("Delhi NCR")),
}

# Age parsing, including the 30-day freshness rule the pipeline applies.
today = datetime.now(timezone.utc).date()
out["posted_dates"] = {
    "one_day_ago": jc._parse_posted_date("1d"),
    "fresh_3d": jc._parse_posted_date("3d"),
    "just_posted": jc._parse_posted_date("Just posted"),
    "hours": jc._parse_posted_date("6h"),
    "yesterday": jc._parse_posted_date("Yesterday"),
    "old_45d": jc._parse_posted_date("45d"),
    "unparseable": jc._parse_posted_date(""),
}

cutoff = datetime.now(timezone.utc) - timedelta(days=30)
out["freshness"] = {
    "today_within": datetime.strptime(jc._parse_posted_date("1d"), "%Y-%m-%d")
    .replace(tzinfo=timezone.utc) >= cutoff,
    "old_outside": datetime.strptime(jc._parse_posted_date("45d"), "%Y-%m-%d")
    .replace(tzinfo=timezone.utc) < cutoff,
    "today_value": today.strftime("%Y-%m-%d")[:0] or "ok",
}

# Request budget must stay a hard ceiling.
out["budget"] = {
    "max_attempts": jc.GLASSDOOR_MAX_ATTEMPTS,
    "max_load_more": jc.GLASSDOOR_MAX_LOAD_MORE,
}

# ─────────────────────────────────────────────────────────────────────────────
# Identity hierarchy (strongest-first: posting id -> canonical URL -> text)
# ─────────────────────────────────────────────────────────────────────────────

_id_card = {"job_id": "77", "href": "/job-listing/one-JV.htm?jl=111", "title": "T", "company": "C", "location": "L"}
_url_card_a = {"job_id": "", "href": "/job-listing/one-JV.htm", "title": "T", "company": "C", "location": "L"}
_url_card_b = {"job_id": "", "href": "/job-listing/one-JV.htm?src=x", "title": "Other", "company": "Z", "location": "Y"}
_text_card_a = {"job_id": "", "href": "", "title": "T", "company": "C", "location": "L"}
_text_card_b = {"job_id": "", "href": "", "title": "T", "company": "C", "location": "L"}

_key_id = jc._glassdoor_card_identity(_id_card, BASE_IN)[0]
_key_url_a = jc._glassdoor_card_identity(_url_card_a, BASE_IN)[0]
_key_url_b = jc._glassdoor_card_identity(_url_card_b, BASE_IN)[0]
_key_text_a = jc._glassdoor_card_identity(_text_card_a, BASE_IN)[0]
_key_text_b = jc._glassdoor_card_identity(_text_card_b, BASE_IN)[0]

out["identity"] = {
    "id_wins_over_url": _key_id == "id:77",
    "url_dedupes_tracking_variants": _key_url_a == _key_url_b and _key_url_a.startswith("url:"),
    "text_fallback_stable": _key_text_a == _key_text_b and _key_text_a.startswith("text:"),
    "text_key_differs_from_url_key": _key_text_a != _key_url_a,
}

# ─────────────────────────────────────────────────────────────────────────────
# Batch folding: the user-visible load-more example
#   batch 1: A, B, C
#   batch 2: A, B, C, D, E   (extractor re-reads the whole document)
#   -> newly discovered in batch 2: D, E; unique total 5; duplicates 3
# ─────────────────────────────────────────────────────────────────────────────

def _fold_card(letter, n):
    return {
        "title": letter,
        "company": "Acme",
        "location": "Gurgaon",
        "job_id": str(n),
        "href": "/job-listing/%s-acme-JV_KO0,1.htm?jl=%d" % (letter.lower(), n),
    }


_seen: set = set()
_fold1 = jc._glassdoor_new_cards([_fold_card("A", 1), _fold_card("B", 2), _fold_card("C", 3)], BASE_IN, _seen)
_fold2 = jc._glassdoor_new_cards(
    [
        _fold_card("A", 1), _fold_card("B", 2), _fold_card("C", 3),
        _fold_card("D", 4), _fold_card("E", 5),
    ],
    BASE_IN,
    _seen,
)
out["dedup"] = {
    "fresh_batch_1": [c["title"] for c in _fold1],
    "fresh_batch_2": [c["title"] for c in _fold2],
    "unique_total": len(_seen),
    "raw_total": 3 + 5,
    "duplicates": (3 + 5) - len(_seen),
}


# ─────────────────────────────────────────────────────────────────────────────
# Fake Playwright: scripted pages driving the real scrape control flow
# ─────────────────────────────────────────────────────────────────────────────

_ACTIVE_SCENARIO: dict = {}

_CLEAN_TITLE = "Software Jobs in Gurgaon | Glassdoor"
_CLEAN_HTML = '<html><body><div data-test="jobs-list"></div></body></html>'


class _FakeLocator:
    """Counts/clicks the only controls the scraper ever locates."""

    def __init__(self, page, selector):
        self._page = page
        self._selector = selector

    @property
    def first(self):
        return self

    def count(self):
        if self._selector == "[data-jobid]":
            return len(self._page._job_cards())
        if self._selector == '[data-test="load-more"]':
            return 1 if self._page._scenario.get("load_more_batch") else 0
        if "keyword-search-input" in self._selector or "search-bar" in self._selector:
            return 1 if self._scenario_search_shell() else 0
        return 0

    def _scenario_search_shell(self):
        return bool(self._page._scenario.get("search_shell"))

    def click(self, timeout=None):
        self._page._click_load_more()


class _FakePage:
    """Playwright surface used by scrape_glassdoor_playwright, scripted."""

    def __init__(self, scenario):
        self._scenario = scenario
        self._pending_batch = None
        self._extra_batch = None
        self.goto_calls = 0

    # -- scripted document ------------------------------------------------
    def _job_cards(self):
        cards = list(self._scenario.get("cards", []))
        if self._extra_batch:
            cards.extend(self._extra_batch)
        return cards

    def _click_load_more(self):
        self._pending_batch = list(self._scenario.get("load_more_batch", []))

    def _become_blocked(self):
        self._scenario["title"] = "Security | Glassdoor"
        self._scenario["html"] = "<html><body>access denied</body></html>"
        self._scenario["search_shell"] = False

    # -- navigation --------------------------------------------------------
    def goto(self, url, timeout=None, wait_until=None):
        self.goto_calls += 1
        self._extra_batch = None
        self._pending_batch = None

        class _Response:
            pass

        res = _Response()
        res.status = self._scenario.get("goto_status", 200)
        return res

    def content(self):
        return self._scenario.get("html", "<html></html>")

    def title(self):
        return self._scenario.get("title", "")

    # -- waits ---------------------------------------------------------------
    def wait_for_selector(self, selector, timeout=None):
        if not self._job_cards():
            if self._scenario.get("block_after_wait"):
                # The document turned into the hard-block page while we waited
                # for cards -- exactly the race the classifier must catch.
                self._become_blocked()
            raise TimeoutError("timed out waiting for %s" % selector)
        return None

    def wait_for_function(self, expression, arg=None, timeout=None):
        # A real browser grows the document after the click; model that here.
        if self._pending_batch is not None:
            self._extra_batch = self._pending_batch
            self._pending_batch = None
        if len(self._job_cards()) > (arg or 0):
            return None
        raise TimeoutError("condition never became true")

    def wait_for_timeout(self, ms):
        return None

    def locator(self, selector):
        return _FakeLocator(self, selector)

    def evaluate(self, js_source):
        """Reproduce GLASSDOOR_EXTRACTOR_JS's output contract for this document.

        One row per data-jobid card, deduped on the posting id inside the page,
        first occurrence winning. Everything downstream of this boundary
        (identity folding, accounting, state machine) is the real Python code.
        """
        if "data-jobid" not in js_source:
            return []
        rows = []
        seen_ids = set()
        for card in self._job_cards():
            job_id = (card.get("job_id") or "").strip()
            if job_id:
                if job_id in seen_ids:
                    continue
                seen_ids.add(job_id)
            loc = card.get("location") or ""
            rows.append({
                "title": card.get("title") or "",
                "company": card.get("company") or "",
                "location": loc,
                "job_id": job_id or None,
                "href": card.get("href") or "",
                "age_text": card.get("age_text"),
                "salary_text": card.get("salary_text"),
                "is_remote": bool(re.search(r"remote|anywhere|work from home", loc, re.I)),
            })
        return rows


class _FakeContext:
    def __init__(self, scenario):
        self._scenario = scenario

    def new_page(self):
        return _FakePage(self._scenario)


class _FakeBrowser:
    def __init__(self, scenario):
        self._scenario = scenario

    def new_context(self, **kwargs):
        return _FakeContext(self._scenario)

    def close(self):
        return None


class _FakeChromium:
    def launch(self, headless=True):
        return _FakeBrowser(_ACTIVE_SCENARIO)


class _FakePlaywrightRoot:
    def __init__(self):
        self.chromium = _FakeChromium()


class _FakeStealth:
    def use_sync(self, pw):
        ctx = self
        class _Ctx:
            def __enter__(self):
                return pw

            def __exit__(self, *exc):
                return False
        return _Ctx()


def _install_fake_playwright():
    """Shadow playwright/playwright-stealth in sys.modules for one scenario."""
    pw = types.ModuleType("playwright")
    sync_api = types.ModuleType("playwright.sync_api")
    sync_api.sync_playwright = lambda: _FakePlaywrightRoot()
    pw.sync_api = sync_api
    stealth = types.ModuleType("playwright_stealth")
    stealth.Stealth = _FakeStealth
    saved = {k: sys.modules.get(k) for k in ("playwright", "playwright.sync_api", "playwright_stealth")}
    sys.modules["playwright"] = pw
    sys.modules["playwright.sync_api"] = sync_api
    sys.modules["playwright_stealth"] = stealth
    return saved


def _restore_playwright(saved):
    for key, mod in saved.items():
        if mod is None:
            sys.modules.pop(key, None)
        else:
            sys.modules[key] = mod


def _run_scenario(scenario, results_wanted=30):
    """Run scrape_glassdoor_playwright against a scripted page.

    Real sleeps are suspended (the fake waits are instantaneous) and the
    scraper's stdout log lines are captured for assertions.
    """
    global _ACTIVE_SCENARIO
    _ACTIVE_SCENARIO = scenario
    saved_modules = _install_fake_playwright()
    real_sleep = time.sleep
    time.sleep = lambda _seconds: None
    buffer = io.StringIO()
    try:
        with contextlib.redirect_stdout(buffer):
            jobs, error, stats = jc.scrape_glassdoor_playwright(
                keyword=scenario.get("keyword", "Software"),
                location=scenario.get("location", "Gurgaon"),
                results_wanted=results_wanted,
                hours_old=720,
                country_indeed="india",
            )
    finally:
        time.sleep = real_sleep
        _restore_playwright(saved_modules)
        _ACTIVE_SCENARIO = {}
    return {
        "job_count": len(jobs),
        "titles": [j.get("title") for j in jobs],
        "error": error,
        "page_state": stats.get("page_state"),
        "stats": {
            "raw_cards": stats.get("raw_cards"),
            "unique_cards": stats.get("unique_cards"),
            "examined": stats.get("examined"),
            "valid": stats.get("valid"),
            "duplicates": stats.get("duplicates"),
            "rejected": stats.get("rejected"),
            "navigations": stats.get("navigations"),
            "load_more_fetches": stats.get("load_more_fetches"),
        },
        "logs": buffer.getvalue().splitlines(),
    }


def _gd_card(letter, n, location="Gurgaon, Haryana", age="1d"):
    return {
        "job_id": str(n),
        "title": "%s Engineer" % letter,
        "company": "Acme",
        "location": location,
        "href": "/job-listing/%s-acme-JV_KO0,1.htm?jl=%d" % (letter.lower(), n),
        "age_text": age,
    }


_BATCH_1 = [_gd_card("A", 1), _gd_card("B", 2), _gd_card("C", 3)]

out["scenarios"] = {
    # Control: a real results page with postings succeeds.
    "results_control": _run_scenario(
        {"title": _CLEAN_TITLE, "html": _CLEAN_HTML, "cards": list(_BATCH_1)},
        results_wanted=3,
    ),
    # Control: a real search page that genuinely has no postings is EMPTY.
    "empty_control": _run_scenario(
        {"title": _CLEAN_TITLE, "html": _CLEAN_HTML, "cards": [], "search_shell": True},
        results_wanted=3,
    ),
    # Regression A: the document hard-blocks while waiting for the results page
    # -- page_state must be `challenge` and the scrape must FAILED, never EMPTY.
    "hard_block_after_open": _run_scenario(
        {
            "title": _CLEAN_TITLE,
            "html": _CLEAN_HTML,
            "cards": [],
            "search_shell": False,
            "block_after_wait": True,
        },
        results_wanted=3,
    ),
    # Regression A (second shape): every navigation serves the Cloudflare
    # interstitial and it never clears.
    "challenge_never_clears": _run_scenario(
        {
            "title": "Just a moment...",
            "html": "<html><body>challenge-platform</body></html>",
            "cards": [],
            "search_shell": True,
        },
        results_wanted=3,
    ),
    # Regression B: load-more re-extracts the whole document (A,B,C,D,E), so
    # only D,E may count as new; metrics must reconcile raw == unique + dup.
    "load_more_dedup": _run_scenario(
        {
            "title": _CLEAN_TITLE,
            "html": _CLEAN_HTML,
            "cards": list(_BATCH_1),
            "load_more_batch": [_gd_card("D", 4), _gd_card("E", 5)],
        },
        results_wanted=5,
    ),
}

print(json.dumps(out, ensure_ascii=True, sort_keys=True))
