# JobFusion Job Fetching Pipeline — Root Cause Analysis & Rebuild Specification

**Prepared for:** JobFusion platform (Company Career section + Job Portal section)
**Based on:** `job_fetching_architecture_report_22-07`
**Goal:** Reliably fetch skill-matched, recency-prioritized (Day 1–7) jobs from up to 1000 company career pages, and from Indeed / Internshala / Wellfound / Naukri / LinkedIn.

---

## PART 1 — Root Cause Analysis (why you're getting 135 companies and thin results)

| # | Root Cause | Evidence in current architecture | Effect |
|---|---|---|---|
| 1 | **No generic career-page adapter exists.** Only 5 known ATS platforms (Greenhouse, Lever, Ashby, SmartRecruiters, Recruitee) are supported, matched by *slug*, not URL. | `careers` adapter hardcodes 5 API shapes; `companySearchUrls.ts` holds only 174 pre-mapped slugs. | Of 1000 submitted career URLs, ~850 that use a custom/non-ATS career page are silently skipped — nothing ever attempts to read them. |
| 2 | **No retry/backoff/proxy rotation.** | Bottleneck table explicitly names Yahoo/Greenhouse/Lever IP rate-limiting as unresolved. | Even within the 174 "supported" companies, ~25% fail per run from throttling — hence ~135 succeeding. |
| 3 | **Progressive fetch has a hard early-stop.** `MIN_RELEVANT_JOB_TARGET = 20` halts the Day1→Day7 crawl as soon as 20 unique matches are found. | Step 3.3 of report. | Even companies with hundreds of live postings only ever contribute a handful before the whole run stops early. |
| 4 | **Keyword starvation.** Search restricted to top 10 (top 3 on Vercel) non-generic keywords. | Step 3.2. | Users with skills that don't reduce well to ≤10 terms get most of their real skillset ignored. |
| 5 | **No queue / concurrency control.** Runs synchronously in the request thread, batches of 8, no BullMQ worker despite being a dependency. | Section 6 scaling table. | At 1000 companies, a single run will exceed serverless timeouts (10s on Vercel) before finishing even one pass. |
| 6 | **"Job portal" adapters don't actually cover Indeed/Internshala/Naukri/LinkedIn.** Current aggregator only hits Himalayas, Arbeitnow, Jobicy, Remotive; Wellfound depends on a Yahoo-HTML-scrape fallback. | Section 4B/4C. | The job-portal section you built has almost no real portal coverage today. |
| 7 | **Weak dedup key** (`title+company+location` hash only). | Section 5. | Legitimate distinct postings can collide; re-posted jobs aren't distinguished from renewed ones. |

**Bottom line:** the pipeline isn't "fetching from 135 companies out of 1000 by choice" — it structurally can only ever talk to companies on 5 specific ATS platforms, and even those are choked by an artificial 20-job early-stop and no resilience against rate-limiting. Fixing this needs (a) a way to actually reach non-ATS career pages, (b) removing/reworking the early-stop, and (c) real queue-based concurrency.

---

## PART 2 — Build Prompt: Company Career Section (target: 1000 companies)

Copy the block below to your AI coding tool (Claude Code, etc.) as the instruction for rebuilding this section.

```
Rebuild the Company Career fetching pipeline in JobFusion to reliably support up to 1000
company career page URLs, strictly filtered by user-required skills, prioritizing jobs
posted in the last 24 hours and progressively covering Day 1 through Day 7.

1. TIERED ADAPTER SYSTEM
   - Tier A (known ATS, keep existing logic): Greenhouse, Lever, Ashby, SmartRecruiters,
     Recruitee. On ingest of a new company URL, auto-detect ATS by inspecting the domain/
     URL pattern (e.g. boards.greenhouse.io, jobs.lever.co, jobs.ashbyhq.com) and route to
     the matching adapter automatically — do not require manual slug mapping.
   - Tier B (semi-structured): detect and use a company's public JSON/XML job feed or
     sitemap (many ATS-less companies expose /sitemap.xml or a jobs JSON endpoint via
     Workday, iCIMS, Taleo, BambooHR, Workable — add adapters for these as they cover a
     large share of mid-size companies).
   - Tier C (generic HTML fallback): for any company URL not matched above, use a
     headless-browser fetch (Playwright) + Cheerio parsing with a configurable selector
     set to extract job title, link, location, and posted date from the career page's
     listing DOM. Allow per-company CSS-selector overrides stored in the DB for pages
     that need manual tuning.
   - Log which tier each of the 1000 companies falls into so failures are diagnosable
     (e.g. "no adapter matched," "selector found 0 jobs," "blocked / 403").

2. INGESTION AT SCALE
   - Store company career URLs in DB with fields: url, detectedProvider, lastSuccessAt,
     lastFailureReason, consecutiveFailures.
   - On each cycle, classify companies into the three tiers above at ingestion time (not
     per-fetch), so routing is O(1) at fetch time.

3. CONCURRENCY & QUEUE (replace synchronous batch-of-8 loop)
   - Move all crawling into BullMQ workers backed by Redis. Enqueue one job per company
     (not per source), so 1000 companies = 1000 queued jobs processed by a worker pool.
   - Set per-domain concurrency limits (e.g. max 2 concurrent requests to the same ATS
     domain) plus global worker concurrency (e.g. 20-40 workers) to avoid IP bans while
     still finishing a full 1000-company pass well within a few minutes, not seconds.
   - Add exponential backoff + retry (e.g. 3 attempts, 2s/8s/30s) on 429/5xx responses.
   - Add optional proxy/rotating-IP support behind a config flag for domains that
     persistently block (log which domains need it rather than guessing upfront).
   - Decouple crawling from the HTTP request entirely — the cron/refresh endpoint should
     only enqueue jobs and return immediately; a separate worker process does the fetching.

4. RECENCY-FIRST FETCHING (Day 1 → Day 7)
   - Remove the hard MIN_RELEVANT_JOB_TARGET early-stop as a global kill-switch. Instead:
     - Always attempt Day 1 (last 24h) for every company on every run — this is the
       priority window.
     - Only fall through to Day 2...Day 7 for companies where Day 1 yielded fewer than a
       configurable per-company minimum (e.g. 5 matches), and make this threshold
       tunable, not a pipeline-wide stop condition.
     - Tag every fetched job with which day-window it was discovered in, so freshness can
       be reported and re-verified (a job seen in Day 3's window should still show its
       real postedAt, not the day-window label).
   - Run the Day 1 pass on a tighter schedule (e.g. every 3-6 hours) than the full Day
     1-7 backfill pass (e.g. once daily), so "posted in the last 24h" jobs surface fast
     without re-scanning 7 days of history every cycle.

5. STRICT SKILL FILTERING
   - Replace substring/alias-only matching with a two-stage filter:
     a) Coarse pre-filter: keep jobs whose title/description contains ANY of the user's
        required skills (current behavior, keep for recall).
     b) Strict filter (new, required): compute the intersection between the job's
        extracted skill set (from title + description, using the same
        extractSkillsFromDB()-derived skill vocabulary) and the user's required skill
        list. Only mark a job as "matched" for a user if the overlap meets a configurable
        threshold (e.g. at least N skills or X% of the user's list) — do not rely on a
        single substring hit for relevance.
   - Do NOT strip all "generic" keywords blindly — keep a smaller stoplist and make it
     configurable, since some users legitimately need generic-sounding skills.
   - Remove the top-10 / top-3(Vercel) keyword cap for the careers section specifically —
     since career-page fetches are now queued and don't share Vercel's 10s constraint,
     search using the user's full skill list.

6. DEDUPLICATION (strengthen)
   - Primary dedup key: `source + sourceId` (the ATS's own job ID) when available — this
     is unambiguous and should always win.
   - Fallback key (only when no stable sourceId exists, e.g. Tier C generic scrape):
     SHA-256 of `company + normalized(title) + location + postedAtDate` (add date to the
     existing hash to stop distinct re-posted jobs from colliding).

7. OBSERVABILITY
   - Extend FetchLog/FailedJob to record: company, tier, jobsFound, jobsMatched,
     httpStatus/error, durationMs, dayWindow.
   - Add a simple dashboard/query to see, per run: how many of the 1000 companies
     succeeded, how many are Tier A/B/C, and top failure reasons — this is what will tell
     you which companies need selector tuning vs. which are just unreachable.

Acceptance criteria: a batch of 1000 arbitrary company career URLs (mixed ATS and
custom) should complete a full crawl cycle without timing out, log a clear
success/failure reason per company, and surface jobs posted within the last 24 hours
as the priority result set, falling back to Day 2-7 only where needed.
```

---

## PART 3 — Build Prompt: Job Portal Section (Indeed, Internshala, Wellfound, Naukri, LinkedIn)

Important context to keep in mind before building this section: **LinkedIn and Naukri actively block automated scraping and enforce this through their Terms of Service**; large-scale scraping of either can get your server IP banned and carries legal/ToS risk. Indeed shut down its free public Jobs API some years ago. The realistic, durable approach is a mix of official/partner APIs and careful, low-volume scraping only where no API exists — not brute-force scraping across all five.

```
Rebuild the Job Portal fetching pipeline in JobFusion to cover Indeed, Internshala,
Wellfound, Naukri, and LinkedIn, using the most reliable available integration method
per portal, with the same skill-strict filtering and Day 1-7 recency behavior as the
Company Career section.

1. PER-PORTAL INTEGRATION STRATEGY (build one adapter per portal, each isolated so a
   failure/block on one portal never blocks the others)

   - Indeed: Indeed's free public Jobs API is discontinued. Use a licensed job-data
     aggregator API that re-syndicates Indeed listings (e.g. a RapidAPI job-search
     provider, or Adzuna's API which itself aggregates multiple boards including Indeed
     partners) rather than scraping indeed.com directly. Store API key in env config.

   - Internshala: Internshala has a semi-public internships listing endpoint used by
     their own site's frontend (JSON responses behind category/keyword query params).
     Build an adapter that calls this endpoint directly (same approach as the existing
     Wellfound GraphQL adapter) rather than scraping rendered HTML, and add a Cheerio-
     based HTML fallback only if the JSON endpoint changes/breaks.

   - Wellfound: keep and harden the existing two-pronged adapter (GraphQL when
     WELLFOUND_SESSION_TOKEN is set; Yahoo-search HTML fallback otherwise). Add
     Google/Bing search fallback as an additional option if Yahoo search itself starts
     blocking, so the fallback isn't single-point-of-failure.

   - Naukri: Naukri aggressively blocks scraping and has no public API. Do NOT attempt
     direct scraping at scale. Options, in order of preference: (a) use a licensed
     third-party API/data provider that has a commercial data-sharing agreement with
     Naukri, (b) support user-submitted/CSV bulk import for Naukri listings, (c) skip
     Naukri automation entirely and clearly mark it "manual/partner only" in the admin
     panel rather than building a scraper that will get blocked and create legal risk.

   - LinkedIn: Same constraint as Naukri, more severe — LinkedIn's ToS explicitly
     prohibits scraping and enforces it technically and legally. Use LinkedIn's official
     Talent/Jobs API only if you have a partnership/developer agreement, or a licensed
     data provider (e.g. a commercial LinkedIn-jobs data reseller). Do not build a raw
     scraper against linkedin.com.

2. SHARED PORTAL PIPELINE (reuse across all 5 adapters)
   - Each portal adapter returns raw results into the same mapToUnified() → UnifiedJob
     contract already defined in the architecture, with `source` extended to include
     "indeed" | "internshala" | "wellfound" | "naukri" | "linkedin".
   - Queue each portal+keyword combination as a separate BullMQ job (same worker pool
     infrastructure as Part 2), so one slow/blocked portal doesn't stall the others.
   - Apply the same Day 1 (priority) → Day 2-7 (backfill) progressive fetch pattern as
     the Company Career section, using each portal's native date-posted filter/sort
     where the API/endpoint supports it (most job-search APIs support a "posted within
     X days" or "sort by date" parameter — use it instead of fetching everything and
     filtering client-side).
   - Apply the same strict skill-overlap filter described in Part 2 section 5.
   - Apply the same strengthened dedup key (source + sourceId, falling back to hash of
     company+title+location+postedAtDate).

3. RESILIENCE
   - Per-portal circuit breaker: if a portal adapter fails N times in a row (e.g. 5),
     automatically pause it for a cooldown period (e.g. 1 hour) and log it, rather than
     retrying immediately and risking a harder IP ban.
   - Track and surface per-portal success rate in the same FetchLog dashboard as Part 2,
     so you can see at a glance which portals are healthy vs. currently blocked.

Acceptance criteria: each portal adapter runs independently, respects the portal's own
rate limits, prioritizes last-24h postings, applies strict skill matching, and logs
clear success/failure/blocked status — with Naukri and LinkedIn explicitly flagged as
requiring a licensed data source rather than raw scraping.
```

---

## PART 4 — Suggested Rollout Order

1. Fix the **Day 1 early-stop and dedup key** first (Part 2, items 4 & 6) — smallest change, immediately increases job volume from your existing 135 companies.
2. Add **BullMQ queueing** (Part 2, item 3) — unblocks scaling to 1000 companies without timeouts.
3. Add **Tier B/C adapters** (Part 2, item 1) — this is what actually gets you from 135 to closer to 1000 usable companies.
4. Build **Job Portal adapters one at a time**, starting with Wellfound (hardening existing) and Internshala (JSON endpoint), before attempting Indeed/Naukri/LinkedIn which need paid/licensed data sources.

---

*This document is a technical specification meant to be handed to your AI coding assistant as build instructions — it does not include actual implementation code, since the right code depends on your existing repo structure, DB schema, and chosen libraries.*
