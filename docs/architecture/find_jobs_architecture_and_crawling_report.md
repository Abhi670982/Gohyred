# Deep Architecture & Crawling Technical Report: Find Jobs Section

**Project:** JobFusion  
**Component:** Find Jobs / Live Portal Crawling & Retrieval Pipeline  
**Date:** July 24, 2026  
**Scope:** Complete End-to-End System Analysis (Frontend, API Layer, Adapters, Scheduler, Database & Crawling Pipeline)

---

## Executive Summary

The **Find Jobs** feature in JobFusion provides real-time and cached job discovery across multiple external job platforms (LinkedIn, Indeed, Internshala, Wellfound) and direct ATS company career boards (Greenhouse, Lever, Ashby, SmartRecruiters). 

The system operates via a dual-layer architecture:
1. **Live On-Demand Portal Crawling (`/api/portal-jobs`)**: Executes parallel web scraping and public API fetching directly triggered when users navigate or search in the job feed.
2. **Background Automated Pipelines & Schedulers (`/api/cron`, `scheduler.ts`, BullMQ, GitHub Actions)**: Continuously fetches, normalizes, deduplicates, and caches fresh jobs into PostgreSQL via Prisma within a strict 7-day (168-hour) rolling visibility window.

---

## 1. High-Level System Architecture & Flow

```
                               ┌──────────────────────────────────────────────┐
                               │             User Browser / Next.js           │
                               │           src/app/jobs/page.tsx              │
                               └──────────────────────┬───────────────────────┘
                                                      │
                                    HTTP GET /api/portal-jobs (or /api/jobs)
                                                      │
                                                      ▼
                               ┌──────────────────────────────────────────────┐
                               │           Next.js Server API Routes          │
                               │          src/app/api/portal-jobs/route.ts   │
                               └──────────────┬────────────────┬──────────────┘
                                              │                │
                        Cache Hit (0-100ms)   │                │ Cache Miss / Live Fetch
                                              ▼                ▼
                         ┌────────────────────────┐  ┌───────────────────────────────────┐
                         │   Prisma & Postgres    │  │    Live Portal Crawler Pipeline   │
                         │   UserJob & Job Tables │  │    src/lib/portal-fetcher/        │
                         └────────────────────────┘  └─────────────────┬─────────────────┘
                                                                       │
                                                   Parallel Adapter Execution (18s limit)
                                                                       │
                                        ┌──────────────────────────────┼──────────────────────────────┐
                                        ▼                              ▼                              ▼
                             ┌─────────────────────┐        ┌─────────────────────┐        ┌─────────────────────┐
                             │  LinkedIn Guest API │        │ Indeed Public HTML  │        │ Internshala JSON    │
                             │  & Cheerio Scraping │        │ & Regex Scraper     │        │ & Search API        │
                             └─────────────────────┘        └─────────────────────┘        └─────────────────────┘
                                        │                              │                              │
                                        └──────────────────────────────┼──────────────────────────────┘
                                                                       ▼
                                                    ┌───────────────────────────────────┐
                                                    │  Query Expansion & Skill Scoring  │
                                                    │  SHA-256 Deduplication Hash       │
                                                    └─────────────────┬─────────────────┘
                                                                      │
                                                                      ▼
                                                    ┌───────────────────────────────────┐
                                                    │  Database Upsert (Job & UserJob)  │
                                                    └───────────────────────────────────┘
```

---

## 2. Database Schema & Data Modeling

The data pipeline relies on two primary Prisma models:

### A. Global Job Table (`Job`)
Stores unique, normalized job postings across all external platforms and direct ATS feeds:
```prisma
model Job {
  id              String         @id @default(cuid())
  title           String
  company         String
  companyLogo     String?
  companyColor    String?
  location        String?
  locationType    String?
  salary          String?
  salaryMin       Float?
  salaryMax       Float?
  experience      String?
  experienceLevel ExperienceLevel? @default(mid)
  type            JobType        @default(full_time)
  skills          String[]       @default([])
  matchScore      Int?           @default(80)
  postedAt        String?
  postedAtDate    DateTime?      @default(now())
  description     String?
  requirements    String[]       @default([])
  source          String?        // e.g., "linkedin", "indeed", "careers", "wellfound"
  applyUrl        String?
  sourceId        String?
  dedupeHash      String?        @unique
  isActive        Boolean        @default(true)
  expiresAt       DateTime?
  fetchedAt       DateTime       @default(now())
  createdAt       DateTime       @default(now())
  updatedAt       DateTime       @updatedAt
}
```

### B. User-Specific Association Table (`UserJob`)
Stores personalized job recommendations per registered user:
```prisma
model UserJob {
  id            String    @id @default(cuid())
  userId        String
  jobId         String
  matchedSkills String[]  @default([])
  matchScore    Int       @default(80)
  discoveredAt  DateTime  @default(now())

  user          User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  job           Job       @relation(fields: [jobId], references: [id], onDelete: Cascade)

  @@unique([userId, jobId])
  @@index([userId, discoveredAt])
}
```

---

## 3. Deep Analysis: How the Crawling Pipeline Works

The live crawler (`src/lib/portal-fetcher/crawler.ts`) and background pipeline (`src/lib/pipeline.ts`) execute scraping and normalization steps as follows:

### Step 1: Skill-Based Query Expansion
If a user searches without an explicit text query, `expandSkillsToQueries()` converts profile skills into targeted search terms (e.g., `["React", "Node.js"]` $\rightarrow$ `["Full Stack Engineer", "Frontend Developer", "Backend Engineer"]`).

### Step 2: Multi-Portal Parallel Crawling
`crawlPortalJobs()` instantiates registry adapters (`LinkedInPortalAdapter`, `IndeedPortalAdapter`, `InternshalaPortalAdapter`, `WellfoundPortalAdapter`) in parallel via `Promise.all()`.
- **Per-Page Deadline:** 18 seconds using `Promise.race()` with timeout handling.
- **Overall Crawl Deadline:** 40 seconds max before aborting slow portals and returning partial results.

### Step 3: Portal Adapter Scraping Strategies
- **LinkedIn (`linkedin.ts`)**:
  1. Primary: Queries `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search` with guest headers.
  2. HTML parsing via `cheerio` extracting `.base-search-card__title`, `.base-search-card__subtitle`, etc.
  3. Fallback: Standard `https://www.linkedin.com/jobs/search` page.
- **Indeed (`indeed.ts`)**:
  - Calls `https://in.indeed.com/jobs` with randomized desktop User-Agents.
  - Extracts embedded JSON-LD scripts (`application/ld+json`) or fallback DOM element parsing for title, company, location, and salary.
- **Internshala (`internshala.ts`)**:
  - Scrapes `https://internshala.com/jobs/` using DOM selectors for title, company, salary/stipend, and posted date strings.
- **Direct ATS Boards (`ats-apis.ts`)**:
  - Public JSON API queries for Greenhouse (`/v1/boards/{slug}/jobs`), Lever (`/v0/postings/{slug}`), Ashby (`/posting-api/job-board/{slug}`), and SmartRecruiters.
  - Strict location parsing: `parseIndiaLocation()` checks if `countryCode === "IN"` or matches Indian tech hubs (Bengaluru, Hyderabad, Gurugram, Pune, Mumbai, NCR).

### Step 4: Normalization & Relative Date Parsing
Posted dates (e.g., `"2 hours ago"`, `"Just posted"`, `"3 days ago"`) are converted into exact ISO timestamps using regex-based relative date resolution (`parsePostedDate()`). Jobs lacking clear timestamps are bounded by default values.

### Step 5: Deduplication Hash (SHA-256)
To prevent duplicate job entries across multiple sources or repeat crawls, a cryptographic hash is generated:
$$\text{dedupeHash} = \text{SHA256}(\text{source} + \text{sourceId} + \text{applyUrl} + \text{title} + \text{company})$$
If a job with the same hash exists, Prisma executes an `upsert`, refreshing metadata without creating duplicate rows.

### Step 6: Skill Match Scoring Algorithm
```ts
const ratio = matchedSkills.length / userSkills.length;
const matchScore = Math.max(80, Math.round(ratio * 100));
```
Every job receives a match score (80%–100%) based on overlap between user skills and job title/description/skills array.

---

## 4. How Jobs Stay Active Every Time (3-Tier Reliability Strategy)

The system employs three fallback tiers to guarantee continuous uptime and instant response times:

```
+-------------------------------------------------------------------------+
|                  1. Instant Database Cache Tier                         |
|   GET /api/portal-jobs returns user cached jobs from Postgres (<50ms)   |
+-------------------------------------------------------------------------+
                                    │
                         If Cache Miss or Force Refresh
                                    ▼
+-------------------------------------------------------------------------+
|                2. Real-Time Distributed Live Crawler                    |
|   Parallel Promise execution with 18s per-portal & 40s overall timeout  |
+-------------------------------------------------------------------------+
                                    │
                      If Server Restart or Background Worker
                                    ▼
+-------------------------------------------------------------------------+
|           3. Hybrid Scheduler (BullMQ + Redis / Cron / GitHub)          |
|  - Production Redis: BullMQ Queue repeaters (every 4h/6h)               |
|  - Production Serverless: GitHub Actions workflow (.github/workflows)    |
|  - Local Dev: In-memory setInterval fallback scheduler                  |
+-------------------------------------------------------------------------+
```

### 1. Rolling 168-Hour (7-Day) Visibility Window
To eliminate expired/stale postings:
$$\text{Visibility Window} = [\text{Now} - 7 \text{ days}, \text{Now}]$$
`getUserCachedJobs()` enforces `postedAtDate >= visibilityFrom`, guaranteeing users only see fresh jobs posted within the last 168 hours.

### 2. BullMQ + Redis Queue System (`scheduler.ts`)
- **Wellfound Queue:** `0 */4 * * *` (Every 4 hours)
- **Careers ATS Queue:** `0 */6 * * *` (Every 6 hours)
- **Aggregator Queue:** `0 */4 * * *` (Every 4 hours)
- **Cleanup Worker:** `0 0 * * *` (Daily at midnight — deletes jobs older than 60 days)

### 3. Serverless GitHub Actions Cron (.github/workflows/crawl-jobs.yml)
If Redis is not provisioned in production, GitHub Actions triggers headless background crawl endpoints on schedule, guaranteeing database freshness without server memory leaks.

---

## 5. Summary Table: Component Responsibility Matrix

| Subsystem | File Location | Key Function / Role |
| :--- | :--- | :--- |
| **Frontend UI** | `src/app/jobs/page.tsx` | Search, filtering, progressive loading state, visual status indicator |
| **Portal API** | `src/app/api/portal-jobs/route.ts` | Handles job requests, checks cache, invokes crawler, upserts to DB |
| **Live Crawler** | `src/lib/portal-fetcher/crawler.ts` | Manages parallel adapter execution, pagination, overall timeouts |
| **Registry** | `src/lib/portal-fetcher/registry.ts` | Portal adapter registration and instantiation |
| **Portal Adapters** | `src/lib/portal-fetcher/adapters/*` | Scraping logic for LinkedIn, Indeed, Internshala, Wellfound |
| **ATS Adapters** | `src/lib/adapters/ats-apis.ts` | JSON API integrations for Greenhouse, Lever, Ashby, SmartRecruiters |
| **Pipeline Core** | `src/lib/pipeline.ts` | Progressive 24h bucket DB queries (`queryUserJobs`), skill extraction |
| **Scheduler** | `src/lib/scheduler.ts` | BullMQ Redis queues & in-memory dev fallback intervals |
| **Database** | `prisma/schema.prisma` | PostgreSQL storage for `Job` and `UserJob` models |
