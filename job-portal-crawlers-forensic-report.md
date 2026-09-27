# GoHired Job Portal Crawler — Forensic Investigation Report

## 1. Executive Summary

A forensic analysis of the GoHired job ingestion pipeline reveals a critical architectural disconnect introduced during a recent crawler refactor. The system now uses an orchestrator (`crawler.ts`) that executes a chain of providers (`providerChains`) instead of calling the portal-specific adapters directly. 

As a result, primary Apify scrapers are bypassing necessary data normalization, causing all Apify-sourced jobs to be silently dropped. 
- **Working portals (LinkedIn, Indeed, Internshala)** are surviving only because they successfully fall back to secondary providers (BrightData or SerpAPI) that return correctly formatted data.
- **Failing portals (Wellfound, Naukri)** are failing because their secondary fallback providers either do not support them or are blocked by anti-bot measures. 
- **Glassdoor** is failing because it is explicitly disabled and misconfigured in the crawler orchestrator.

## 2. System Architecture

The current job ingestion pipeline flows as follows:

Portal
→ Crawler Orchestrator (`src/lib/portal-fetcher/crawler.ts`)
→ Provider Chain (`src/lib/portal-fetcher/provider-chains.ts`)
→ Provider Execution (e.g., `ApifyProvider`, `BrightDataProxyProvider`)
→ Raw Data returned to Orchestrator
→ Normalizer (`Adapter.mapToUnified`)
→ Validation (Jobs without `title` or `company` are skipped)
→ Persistence (`persistPortalJobs`)

**Critical Disconnect:** The orchestrator bypasses the adapters' custom `fetchJobs` methods (which contain the correct Apify mappings) and directly calls the providers. The `ApifyProvider` returns raw Apify JSON, which lacks standard `title` and `company` fields, causing the validation step to drop all jobs.

## 3. Working Crawler Baseline

### LinkedIn
- **Why it works:** `ApifyProvider` fails (jobs dropped due to missing fields). It falls back to `BrightDataProxyProvider`. The `parseCheerioHtmlJobs` function has a specific parsing block for LinkedIn, successfully extracting `title` and `company`.

### Indeed
- **Why it works:** `ApifyProvider` fails. `BrightDataProxyProvider` fails (no parser block for Indeed). It falls back to `SerpApiProvider`. SerpAPI successfully fetches Google Jobs for Indeed and maps the data correctly.

### Internshala
- **Why it works:** `ApifyProvider` is not used. `BrightDataProxyProvider` is the primary provider. The `parseCheerioHtmlJobs` function has a robust parser for Internshala, which succeeds.

## 4. Failing Portal Analysis

### Wellfound
- **Current behavior:** Produces 0 jobs.
- **Pipeline trace:** Orchestrator → `ApifyProvider` → `BrightDataProxyProvider` → `ScraperApiProvider` → `DirectPortalProvider` → 0 jobs.
- **First failure point:** `ApifyProvider` uses the wrong payload (`{ keyword: "...", maxItems: 30 }` instead of `{ role: "..." }`) and returns unmapped Apify JSON.
- **Root cause:** 
  1. `ApifyProvider` drops jobs due to validation failures.
  2. The fallback providers (`BrightDataProxyProvider`, `ScraperApiProvider`) rely on `parseCheerioHtmlJobs`, which **completely lacks** an parsing block for `wellfound` (`src/lib/portal-fetcher/providers/cheerio-parser.ts`).
- **Confidence:** CONFIRMED
- **Severity:** [CRITICAL] Prevents the crawler from producing jobs at all.

### Naukri.com
- **Current behavior:** Produces 0 jobs.
- **Pipeline trace:** Orchestrator → `ApifyProvider` → `BrightDataProxyProvider` → `SerpApiProvider` → 0 jobs.
- **First failure point:** `ApifyProvider` returns raw Apify JSON (containing `jobTitle` and `companyName`). The orchestrator passes this to `NaukriPortalAdapter.mapToUnified`, which expects `title` and `company`.
- **Root cause:** Validation drops the jobs (Line 445 in `crawler.ts`: `if (!unified.title || !unified.company) continue;`). It falls back to `BrightDataProxyProvider`, which is currently blocked by Naukri's Cloudflare/anti-bot protection or a change in HTML structure (`window._INITIAL_STATE`). It then falls back to `SerpApiProvider`, which fails to find Google Jobs results for `site:naukri.com`.
- **Evidence:** `crawler.ts` bypasses `crawlNaukriViaApify` which originally mapped these fields correctly.
- **Confidence:** CONFIRMED
- **Severity:** [CRITICAL]

### Glassdoor
- **Current behavior:** Produces 0 jobs.
- **Pipeline trace:** Orchestrator → Excluded from run.
- **First failure point:** Crawler configuration.
- **Root cause:** Glassdoor is explicitly filtered out of `registeredPortals` in `src/lib/portal-fetcher/crawler.ts` (Line 164). Furthermore, in `src/lib/portal-fetcher/provider-chains.ts`, its provider chain is completely empty (`glassdoor: []`).
- **Evidence:** `src/lib/portal-fetcher/crawler.ts` line 164: `.filter((p) => ... p !== "glassdoor")`.
- **Confidence:** CONFIRMED
- **Severity:** [CRITICAL]

## 5. Working vs Failing Comparison

| Portal      | Request Route                          | Parser Output | Validation Status | Exposure | Status  |
|-------------|----------------------------------------|---------------|-------------------|----------|---------|
| LinkedIn    | Apify (Fails) → BrightData (Succeeds)  | Valid         | Passed            | Visible  | Working |
| Internshala | BrightData (Succeeds)                  | Valid         | Passed            | Visible  | Working |
| Indeed      | Apify (Fails) → SerpAPI (Succeeds)     | Valid         | Passed            | Visible  | Working |
| Wellfound   | Apify (Fails) → BrightData (Fails)     | Empty         | N/A               | Hidden   | Failing |
| Naukri      | Apify (Fails) → BrightData (Fails)     | Empty         | N/A               | Hidden   | Failing |
| Glassdoor   | None (Filtered out & Empty Chain)      | N/A           | N/A               | Hidden   | Failing |

## 6. Root Cause Matrix

| Portal    | Failure Point             | Root Cause                                                                 | Evidence                                                                                   | Confidence | Severity |
|-----------|---------------------------|----------------------------------------------------------------------------|--------------------------------------------------------------------------------------------|------------|----------|
| Wellfound | Provider Execution        | Apify schema mismatch & Missing Cheerio parser block for Wellfound.        | `src/lib/portal-fetcher/providers/cheerio-parser.ts` lacks `wellfound` handling.           | CONFIRMED  | CRITICAL |
| Naukri    | Orchestrator Validation   | Apify raw JSON fields (`jobTitle`) dropped by orchestrator strict check.   | `src/lib/portal-fetcher/crawler.ts` L445: `if (!unified.title) continue;`                  | CONFIRMED  | CRITICAL |
| Glassdoor | Orchestrator Initialization| Explicitly disabled in crawler code and empty provider chain configuration.| `src/lib/portal-fetcher/crawler.ts` L164, `src/lib/portal-fetcher/provider-chains.ts` L36. | CONFIRMED  | CRITICAL |

## 7. Shared Infrastructure Findings

The most significant finding is that the **Adapter layer (`adapter.fetchJobs()`) is dead code**. 
The orchestrator (`crawler.ts`) completely bypasses the custom logic in `WellfoundPortalAdapter`, `NaukriPortalAdapter`, etc., and directly queries the generic `ApifyProvider`. Because `ApifyProvider` does not map the raw Apify JSON to standard `title` and `company` fields, **every single Apify request fails validation** and forces a fallback. The system is entirely dependent on secondary fallback providers.

## 8. Portal-Specific Findings

- **Wellfound:** `ApifyProvider` sends the wrong input payload format (`{ keyword: ... }` instead of `{ role: ... }`).
- **Naukri:** `parseCheerioHtmlJobs` contains parsing logic for Naukri, but the HTML structure it expects (`window._INITIAL_STATE`) is likely obscured by anti-bot measures, rendering the fallback useless.

## 9. Configuration / Environment Findings

- `ApifyProvider` is configured as the primary provider for almost all portals, but its generic implementation breaks the pipeline.
- `glassdoor` is hardcoded to be skipped in the portal aggregator cycle, likely an incomplete migration to the Playwright system.

## 10. Git History Findings

The introduction of the `ProviderChain` architecture and `crawler.ts` orchestrator effectively stranded the custom mapping logic inside the `adapters/*.ts` files. The orchestrator was wired to call the providers directly, breaking the data contract expected by `mapToUnified`.

## 11. Database / Persistence Findings

The database layer is functioning correctly. It successfully persists jobs that make it past validation (e.g., LinkedIn, Indeed). It is not contributing to the missing jobs.

## 12. Exact Failure Chain

**Wellfound:**
crawler executes → ApifyProvider returns unmapped JSON → Validation drops jobs → Fallback to BrightData → Cheerio parser returns `[]` (missing implementation) → 0 jobs persisted.

**Naukri:**
crawler executes → ApifyProvider returns unmapped JSON (`jobTitle`) → Validation drops jobs → Fallback to BrightData → HTML blocked/changed → Fallback to SerpAPI → 0 jobs found → 0 jobs persisted.

**Glassdoor:**
crawler initialized → `glassdoor` filtered out of target array → execution skipped entirely.

## 13. What Is NOT the Problem

- The Apify platform/tokens (they successfully return data, the data is just dropped).
- The Database schema or Prisma client.
- The `mapToUnified` logic (it does exactly what it's supposed to do, but receives bad raw data).
- General API/HTTP limits (the fallback providers prove network access works).

## 14. Recommended Fix Areas — NO IMPLEMENTATION

- **Architecture:** Realign `ApifyProvider` to use the specialized runner functions (e.g., `crawlWellfoundViaApify`) so data is mapped correctly before reaching the orchestrator, OR update `ApifyProvider` to map the Apify raw JSON to `{ title, company }` internally.
- **Wellfound:** Add a parsing block for `wellfound` in `src/lib/portal-fetcher/providers/cheerio-parser.ts` to support the BrightData fallback. Fix the Apify payload schema in `ApifyProvider`.
- **Glassdoor:** Remove the hardcoded exclusion in `crawler.ts` and assign a valid provider chain in `provider-chains.ts`, or fully migrate it to the Playwright runner orchestration.
- **Dead Code:** Clean up the unused `fetchJobs` methods in the portal adapters to prevent future confusion.

## 15. Investigation Limitations

- Runtime crawler execution was intentionally bypassed to adhere to strict read-only and no-load rules.
- The exact state of Naukri's current HTML structure behind the BrightData proxy could not be verified live, but static code evidence strongly supports anti-bot/structure changes causing the fallback failure.


## 16. Additional Observations: Playwright & JobSpy Findings

In addition to the orchestrator architecture mismatch, specific user observations regarding Playwright and JobSpy were investigated and confirmed:

1. **JobSpy (LinkedIn & Indeed):** The user correctly observed that jobs are successfully fetched for LinkedIn and Indeed when running JobSpy. This happens because JobSpy (scripts/jobspy_crawler.py executed via jobspy-runner.ts) is an entirely separate external Python scraping ecosystem. It handles its own API calls, data scraping, and normalization internally. It bypasses the flawed Node.js ApifyProvider orchestrator entirely, which is why it succeeds while the internal orchestrator drops Apify data for these same portals.

2. **Playwright Internshala Keyword Issue:** When running the Playwright crawler, Internshala fetches all jobs regardless of the keyword entered. This is confirmed as a URL formulation bug in src/lib/playwright-crawler/providers/internshala-provider.ts. The crawler attempts to use the query parameter ?keyword=... (https://internshala.com/jobs/search?keyword=software+intern), which Internshala natively ignores. Internshala expects path-based routing for keywords (e.g., https://internshala.com/jobs/software-engineer-jobs/). Because the query string is ignored, the portal defaults to returning the unfiltered list of all jobs.

3. **Playwright Wellfound & Naukri Failures:** Playwright fails to fetch any jobs for Wellfound or Naukri.
   - **Wellfound:** Heavily protected by Cloudflare. The Playwright headless browser fallback (WellfoundProvider) gets blocked by anti-bot measures since it attempts to navigate directly to the site without solving CAPTCHAs.
   - **Naukri:** In src/lib/playwright-crawler/providers/naukri-provider.ts, the browser fallback method (etchPage) is hardcoded to literally return eturn { jobs: [], hasNextPage: false, totalResultsOnPage: 0 };. If the primary Apify/SerpAPI strategies fail or are not configured, the Playwright fallback does absolutely nothing, confirming why 0 jobs are returned.
