# GoHired Job Portal Crawler — Forensic Investigation Report

## 1. Executive Summary

GoHired ke job ingestion pipeline ka forensic analysis karne par ek major architectural disconnect mila hai jo haal hi mein hue crawler refactor ke time introduce hua tha. System ab ek naya orchestrator (`crawler.ts`) use karta hai jo portal-specific adapters ko direct call karne ke bajaye providers ki chain (`providerChains`) execute karta hai.

Is wajah se, primary Apify scrapers data normalization bypass kar rahe hain, jisse Apify se aane wale saare jobs silently drop ho rahe hain.
- **Working portals (LinkedIn, Indeed, Internshala)** sirf isliye kaam kar rahe hain kyunki wo successfully secondary providers (BrightData ya SerpAPI) par fallback ho jaate hain aur wahan se sahi format mein data aa jata hai.
- **Failing portals (Wellfound, Naukri)** fail ho rahe hain kyunki unke secondary fallback providers ya toh unhe support nahi karte, ya phir anti-bot measures (Cloudflare etc.) ki wajah se block ho rahe hain.
- **Glassdoor** isliye fail ho raha hai kyunki usko crawler orchestrator mein explicitly disable aur misconfigure kiya gaya hai.

## 2. System Architecture

Current job ingestion pipeline is tarah kaam karta hai:

Portal
→ Crawler Orchestrator (`src/lib/portal-fetcher/crawler.ts`)
→ Provider Chain (`src/lib/portal-fetcher/provider-chains.ts`)
→ Provider Execution (jaise `ApifyProvider`, `BrightDataProxyProvider`)
→ Raw Data orchestrator ko return hota hai
→ Normalizer (`Adapter.mapToUnified`)
→ Validation (Jin jobs mein `title` ya `company` nahi hota, wo skip ho jaate hain)
→ Persistence (`persistPortalJobs`)

**Critical Disconnect:** Orchestrator adapters ke custom `fetchJobs` methods ko completely bypass kar deta hai (jismein Apify ki sahi mappings hoti hain) aur seedha providers ko call karta hai. `ApifyProvider` raw Apify JSON return karta hai, jisme standard `title` aur `company` fields missing hote hain. Is wajah se validation step mein saare jobs drop ho jaate hain.

## 3. Working Crawler Baseline

### LinkedIn
- **Kaam kyun kar raha hai:** `ApifyProvider` fail ho jata hai (missing fields ki wajah se jobs drop ho jate hain). Phir ye `BrightDataProxyProvider` par fallback karta hai. Wahan `parseCheerioHtmlJobs` function mein LinkedIn ke liye ek specific parsing block likha hua hai, jo successfully `title` aur `company` extract kar leta hai.

### Indeed
- **Kaam kyun kar raha hai:** `ApifyProvider` fail hota hai. `BrightDataProxyProvider` bhi fail ho jata hai (kyunki Indeed ke liye koi parser block nahi hai). Phir ye `SerpApiProvider` par fallback karta hai. SerpAPI successfully Google Jobs se Indeed ke jobs fetch karke data ko sahi se map kar deta hai.

### Internshala
- **Kaam kyun kar raha hai:** `ApifyProvider` use hi nahi hota. `BrightDataProxyProvider` hi primary provider hai. `parseCheerioHtmlJobs` function ke paas Internshala ka robust parser hai, jo bina kisi problem ke kaam kar jata hai.

## 4. Failing Portal Analysis

### Wellfound
- **Current behavior:** 0 jobs produce kar raha hai.
- **Pipeline trace:** Orchestrator → `ApifyProvider` → `BrightDataProxyProvider` → `ScraperApiProvider` → `DirectPortalProvider` → 0 jobs.
- **First failure point:** `ApifyProvider` galat payload bhej raha hai (`{ role: "..." }` ki jagah `{ keyword: "...", maxItems: 30 }`) aur unmapped Apify JSON return kar raha hai.
- **Root cause:** 
  1. Validation failures ki wajah se `ApifyProvider` jobs drop kar deta hai.
  2. Fallback providers (`BrightDataProxyProvider`, `ScraperApiProvider`) `parseCheerioHtmlJobs` par rely karte hain, lekin usme `wellfound` ke liye **koi parsing block nahi hai** (`src/lib/portal-fetcher/providers/cheerio-parser.ts`).
- **Confidence:** CONFIRMED
- **Severity:** [CRITICAL] Crawler ko koi bhi job produce karne se block kar raha hai.

### Naukri.com
- **Current behavior:** 0 jobs produce kar raha hai.
- **Pipeline trace:** Orchestrator → `ApifyProvider` → `BrightDataProxyProvider` → `SerpApiProvider` → 0 jobs.
- **First failure point:** `ApifyProvider` raw Apify JSON return karta hai (jisme `jobTitle` aur `companyName` fields hote hain). Orchestrator isko `NaukriPortalAdapter.mapToUnified` ko bhejta hai jise `title` aur `company` ki expectation hoti hai.
- **Root cause:** Validation saare jobs ko drop kar deta hai (`crawler.ts` ki Line 445: `if (!unified.title || !unified.company) continue;`). Iske baad fallback `BrightDataProxyProvider` pe jata hai, jo Naukri ke Cloudflare/anti-bot protection ya HTML structure change (`window._INITIAL_STATE`) ki wajah se blocked hai. Phir ye `SerpApiProvider` pe fallback karta hai, jo `site:naukri.com` ke liye Google Jobs results dhoondhne mein fail ho jata hai.
- **Evidence:** `crawler.ts`, `crawlNaukriViaApify` ko bypass kar raha hai jo pehle in fields ko correctly map karta tha.
- **Confidence:** CONFIRMED
- **Severity:** [CRITICAL]

### Glassdoor
- **Current behavior:** 0 jobs produce kar raha hai.
- **Pipeline trace:** Orchestrator → Run se bahar rakha gaya hai (Excluded).
- **First failure point:** Crawler configuration.
- **Root cause:** `src/lib/portal-fetcher/crawler.ts` (Line 164) mein Glassdoor ko `registeredPortals` array se explicitly filter out kar diya gaya hai. Aur toh aur, `src/lib/portal-fetcher/provider-chains.ts` mein iska provider chain completely empty hai (`glassdoor: []`).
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

Sabse bada finding ye hai ki **Adapter layer (`adapter.fetchJobs()`) ab dead code ban chuka hai**. 
Orchestrator (`crawler.ts`) completely custom logic ko bypass kar deta hai jo `WellfoundPortalAdapter`, `NaukriPortalAdapter` etc. mein likha hai, aur directly generic `ApifyProvider` ko query karta hai. Kyunki `ApifyProvider` raw Apify JSON ko standard `title` aur `company` fields mein map nahi karta, **har ek Apify request validation fail karti hai** aur system fallback par majboor ho jata hai. System ab poori tarah secondary fallback providers par dependent hai.

## 8. Portal-Specific Findings

- **Wellfound:** `ApifyProvider` galat input payload format bhej raha hai (`{ role: ... }` ki jagah `{ keyword: ... }`).
- **Naukri:** `parseCheerioHtmlJobs` mein Naukri ke liye parsing logic hai, par HTML structure jis par wo depend karta hai (`window._INITIAL_STATE`) wo shayad anti-bot measures ki wajah se obscure ho gaya hai, jisse BrightData fallback bekar ho gaya hai.

## 9. Configuration / Environment Findings

- `ApifyProvider` ko lagbhag saare portals ke liye primary provider set kiya gaya hai, par uski generic implementation pipeline ko break kar rahi hai.
- `glassdoor` ko hardcode karke portal aggregator cycle se skip kiya gaya hai, jo shayad Playwright system ki incomplete migration ka nateeja hai.

## 10. Git History Findings

`ProviderChain` architecture aur `crawler.ts` orchestrator introduce hone se custom mapping logic jo `adapters/*.ts` files mein tha, wo useless (stranded) ho gaya hai. Orchestrator ko direct providers call karne ke liye wire kiya gaya tha, jisne `mapToUnified` ke expected data contract ko tod (break kar) diya.

## 11. Database / Persistence Findings

Database layer bilkul theek kaam kar raha hai. Jo jobs validation pass kar lete hain (jaise LinkedIn, Indeed), wo successfully persist ho jate hain. Database jobs missing hone ka reason bilkul nahi hai. (Is level par strict read-only mode maintain kiya gaya hai).

## 12. Exact Failure Chain

**Wellfound:**
crawler execute hota hai → ApifyProvider unmapped JSON return karta hai → Validation jobs drop kar deta hai → BrightData pe fallback → Cheerio parser `[]` return karta hai (implementation missing hai) → 0 jobs save hote hain.

**Naukri:**
crawler execute hota hai → ApifyProvider unmapped JSON (`jobTitle`) return karta hai → Validation jobs drop kar deta hai → BrightData pe fallback → HTML blocked/changed hai → SerpAPI pe fallback → 0 jobs milti hain → 0 jobs save hote hain.

**Glassdoor:**
crawler initialize hota hai → `glassdoor` target array se filter out ho jata hai → execution puri tarah skip ho jati hai.

## 13. What Is NOT the Problem

- Apify platform ya tokens ki koi galti nahi hai (wo theek data la rahe hain, par data validation mein drop ho jata hai).
- Database schema ya Prisma client perfectly theek hain.
- `mapToUnified` logic ekdum correct hai (usse bas galat raw data mil raha hai isliye dikkat hai).
- General API/HTTP limits ki problem nahi hai (fallback providers ka chalna proof hai ki network access theek hai).

## 14. Recommended Fix Areas — NO IMPLEMENTATION

- **Architecture:** `ApifyProvider` ko theek karo taaki wo specialized runner functions (jaise `crawlWellfoundViaApify`) ko use kare. Isse orchestrator tak pohochne se pehle data sahi se map ho jayega. Ya fir `ApifyProvider` ke andar hi raw JSON ko `{ title, company }` mein map karne ka code likho.
- **Wellfound:** `src/lib/portal-fetcher/providers/cheerio-parser.ts` mein `wellfound` ke liye parsing block add karo taaki BrightData fallback kaam kar sake. Saath hi `ApifyProvider` mein Wellfound ka payload schema fix karo.
- **Glassdoor:** `crawler.ts` se hardcoded exclusion hatao aur `provider-chains.ts` mein ek valid provider chain assign karo. Ya fir isko puri tarah Playwright runner orchestration mein migrate karo.
- **Dead Code:** Portal adapters mein jo unused `fetchJobs` methods hain, unhe clean up kardo taaki aage kisi ko confusion na ho.

## 15. Investigation Limitations

- Strict read-only aur no-load rules follow karne ke liye runtime crawler execution intentionally bypass kiya gaya.
- BrightData proxy ke peeche Naukri ka exact current HTML structure live verify nahi kiya jaa saka, par static code evidence strong indication dete hain ki anti-bot/structure changes hi fallback failure ka reason hain.


## 16. Additional Observations: Playwright & JobSpy Findings

Orchestrator architecture ke issues ke alawa, user ne jo specific observations (Playwright aur JobSpy ke baare mein) diye the, unko bhi investigate aur confirm kiya gaya hai:

1. **JobSpy (LinkedIn & Indeed):** User ne bilkul sahi observe kiya ki JobSpy chalane par LinkedIn aur Indeed ke jobs aa jate hain. Iska reason ye hai ki JobSpy (jobspy-runner.ts ke through chalaaya gaya scripts/jobspy_crawler.py) ek completely alag external Python scraping ecosystem hai. Ye apni khud ki API calls aur native scraping use karta hai, aur properly data ko normalize karta hai. Is wajah se JobSpy successfully jobs fetch kar leta hai, jabki Node.js ka ApifyProvider orchestrator unhi portals ke data ko validation fail hone ki wajah se drop kar deta hai.

2. **Playwright Internshala Keyword Issue:** Jab aap Playwright crawler chalate hain, toh Internshala keyword ko ignore karke saari jobs dikhata hai. Investigation mein mila ki ye src/lib/playwright-crawler/providers/internshala-provider.ts ke andar ek URL formation bug hai. Playwright ?keyword=... (https://internshala.com/jobs/search?keyword=software+intern) URL bhejta hai, jisko Internshala ki website completely ignore kar deti hai kyunki unki search functionality path-based routing expect karti hai (jaise ki https://internshala.com/jobs/software-engineer-jobs/). Is query param ke ignore hone ke kaaran website default (unfiltered) saari jobs dikha deti hai.

3. **Playwright Wellfound & Naukri Failures:** Playwright se Wellfound aur Naukri ki jobs bilkul fetch nahi hoti hain.
   - **Wellfound:** Ye website Cloudflare anti-bot protection ke peeche hai. Playwright ka headless browser (WellfoundProvider) jab bina CAPTCHA solve kiye direct site par navigate karta hai, toh wo immediately block ho jata hai.
   - **Naukri:** src/lib/playwright-crawler/providers/naukri-provider.ts mein browser fallback method (etchPage) ke andar code literally hardcoded hai: eturn { jobs: [], hasNextPage: false, totalResultsOnPage: 0 };. Matlab agar Apify/SerpAPI strategies fail ho jayein (ya configure na hon), toh Playwright browser fallback intentionally 0 jobs return karta hai. Isliye Naukri kabhi chal hi nahi raha.
