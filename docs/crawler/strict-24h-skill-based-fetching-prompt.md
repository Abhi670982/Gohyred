# STRICT PROMPT — 24-Hour Recency + Skill-Based Job Fetching
# Enhancement to Option B (Render Crawler + Vercel Frontend)

---

## PRIME DIRECTIVE

Every part of this system — the crawler, the database write, the API
response, and the frontend display — must enforce two non-negotiable rules:

```
RULE 1: Only jobs posted within the last 24 hours are fetched, stored, and shown.
        Any job older than 24 hours is silently discarded. No exceptions.

RULE 2: Jobs are fetched exclusively using the user's extracted skills as
        search keywords. Generic fallback terms like "software engineer"
        are forbidden unless zero skills exist in the database.
```

These rules apply at EVERY layer. If a layer cannot enforce them, it must
reject the data entirely rather than pass it through unchecked.

---

## Layer 1 — Skill Extraction (Crawler Side)

### What to build

Before the crawler runs a single search, it must read the current user's
skills from MongoDB. These skills become the ONLY search keywords.

```ts
// crawler/src/skills.ts

import mongoose from "mongoose";

// Reads all distinct skills stored across all user profiles in the DB
// Returns a deduplicated, prioritized list for crawling
export async function extractSkillsFromDB(): Promise<string[]> {
  // Assumes a User/Profile collection with a `skills` string array field
  // Adjust the collection/field name to match your actual schema
  const db     = mongoose.connection.db;
  const result = await db
    .collection("profiles")
    .aggregate([
      { $unwind: "$skills" },
      { $group: { _id: { $toLower: "$skills" }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },   // most common skills first
      { $limit: 10 },             // top 10 skills max — prevents crawl overload
    ])
    .toArray();

  const skills = result.map((r: any) => r._id as string).filter(Boolean);

  if (skills.length === 0) {
    // RULE 2 enforcement: if no skills exist, log warning and return empty.
    // Do NOT fall back to generic terms.
    console.warn(
      "SKILL EXTRACTION: No skills found in DB. Crawl aborted. " +
      "User must add skills to their profile before job fetching runs."
    );
    return [];
  }

  // Strip noise keywords that produce irrelevant job results
  const BLOCKED_KEYWORDS = [
    "git", "html", "css", "agile", "jira", "confluence",
    "ms office", "excel", "word", "powerpoint", "slack",
  ];

  return skills.filter(skill => !BLOCKED_KEYWORDS.includes(skill));
}
```

### Update `pipeline.ts` to use extracted skills

```ts
// crawler/src/pipeline.ts  — replace the hardcoded keywords block

import { extractSkillsFromDB } from "./skills";

export async function runCrawl() {
  // RULE 2: Skills from DB are the ONLY source of keywords
  const skills = await extractSkillsFromDB();

  if (skills.length === 0) {
    console.warn("Crawl skipped — no skills in database.");
    await FetchLog.create({
      source:    "careers",
      status:    "skipped",
      reason:    "No skills found in DB",
      crawledAt: new Date(),
    });
    return;
  }

  console.log(`Crawling for skills: ${skills.join(", ")}`);
  // ... rest of crawl using `skills` as keywords
}
```

### Update the cron route to NOT accept keywords from outside

```ts
// crawler/src/routes/crawl.ts

// REMOVE any logic that reads keywords from request body or env var
// Keywords come ONLY from the DB skills extraction

crawlRoute.post("/crawl", async (req, res) => {
  // Auth check
  if (req.headers["x-cron-secret"] !== process.env.CRON_SECRET) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  // Cooldown check
  // ... (unchanged from Option B)

  // Respond immediately
  res.json({ message: "Crawl started", at: new Date().toISOString() });

  // Background: skills come ONLY from DB — no external keyword input accepted
  runCrawl().catch(err => console.error("Crawl failed:", err));
});
```

---

## Layer 2 — Date Parsing (The Critical Layer)

### The Problem

Indeed, Internshala and most job sites show relative dates, not ISO timestamps:
- "Just posted"
- "Today"
- "2 hours ago"
- "Posted 5 hours ago"
- "1 day ago"
- "3 days ago"
- "30+ days ago"

The crawler must convert these to absolute timestamps and enforce the 24-hour
rule at parse time — not after storage.

### Build a strict date parser

```ts
// crawler/src/utils/parse-posted-date.ts

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export interface ParsedDate {
  timestamp: Date;
  isWithin24Hours: boolean;
}

export function parsePostedDate(raw: string | null | undefined): ParsedDate | null {
  if (!raw) return null;

  const text = raw.toLowerCase().trim();
  const now  = Date.now();

  // ── Patterns that are ALWAYS within 24 hours ──────────────────────
  if (
    text.includes("just posted") ||
    text.includes("just now") ||
    text.includes("today") ||
    text.includes("moments ago") ||
    text === "new"
  ) {
    return { timestamp: new Date(now), isWithin24Hours: true };
  }

  // ── "X minutes ago" ───────────────────────────────────────────────
  const minutesMatch = text.match(/(\d+)\s*min/);
  if (minutesMatch) {
    const ms = parseInt(minutesMatch[1]) * 60 * 1000;
    return { timestamp: new Date(now - ms), isWithin24Hours: true };
  }

  // ── "X hours ago" ─────────────────────────────────────────────────
  const hoursMatch = text.match(/(\d+)\s*hour/);
  if (hoursMatch) {
    const hours = parseInt(hoursMatch[1]);
    const ms    = hours * 60 * 60 * 1000;
    return {
      timestamp:       new Date(now - ms),
      isWithin24Hours: hours <= 24,
    };
  }

  // ── "X days ago" ─────────────────────────────────────────────────
  const daysMatch = text.match(/(\d+)\s*day/);
  if (daysMatch) {
    const days = parseInt(daysMatch[1]);
    return {
      timestamp:       new Date(now - days * 24 * 60 * 60 * 1000),
      isWithin24Hours: days < 1, // "1 day ago" = potentially 24-48h, reject it
    };
  }

  // ── ISO / standard date strings ──────────────────────────────────
  const parsed = new Date(raw);
  if (!isNaN(parsed.getTime())) {
    return {
      timestamp:       parsed,
      isWithin24Hours: now - parsed.getTime() <= TWENTY_FOUR_HOURS_MS,
    };
  }

  // ── RULE 1 ENFORCEMENT: unparseable date = reject the job ────────
  // Do NOT assume the job is recent if we can't confirm it.
  console.warn(`STRICT DATE FILTER: Could not parse date "${raw}" — job rejected`);
  return null;
}
```

### How to use it in every adapter

```ts
// In indeed.ts, internshala.ts — wrap every job extraction with:

import { parsePostedDate } from "../utils/parse-posted-date";

// Inside the .each() extraction loop:
const rawDate  = $(el).find("[class*='date'], time").text().trim();
const parsed   = parsePostedDate(rawDate);

// RULE 1: Reject if date unparseable OR older than 24 hours
if (!parsed || !parsed.isWithin24Hours) {
  return; // skip this job entirely
}

results.push({
  ...jobData,
  postedAt:        parsed.timestamp,
  postedAtDisplay: rawDate, // keep original string for UI display
});
```

---

## Layer 3 — Adapter-Level Enforcement

### Indeed Adapter — Strict 24h + Skill Filter

```ts
// crawler/src/adapters/indeed.ts

import { withPage } from "../browser-pool";
import { parsePostedDate } from "../utils/parse-posted-date";

export async function fetchIndeedJobs(skill: string): Promise<any[]> {
  // Use "date posted" filter in the URL itself — first line of defense
  // f_TPR=r86400 = posted in last 24 hours (86400 seconds)
  const url = `https://in.indeed.com/jobs`
    + `?q=${encodeURIComponent(skill)}`
    + `&l=India`
    + `&f_TPR=r86400`          // ← CRITICAL: Indeed's built-in 24h filter
    + `&fromage=1`             // ← secondary: "from age 1 day"
    + `&sort=date`;            // ← sort by newest first

  try {
    return await withPage(async (page) => {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
      await page.waitForSelector("[data-jk]", { timeout: 10000 }).catch(() => {});

      const html = await page.content();
      const $    = cheerio.load(html);
      const jobs: any[] = [];

      $("[data-jk]").each((_, el) => {
        const rawDate = $(el).find("[class*='date'], time, [data-testid*='date']")
          .first().text().trim();

        // RULE 1: Parse and enforce 24h at extraction
        const parsedDate = parsePostedDate(rawDate);
        if (!parsedDate || !parsedDate.isWithin24Hours) return;

        const title   = $(el).find("[class*='jobTitle'] a, h2 a").text().trim();
        const company = $(el).find("[data-testid='company-name']").text().trim();
        const loc     = $(el).find("[data-testid='text-location']").text().trim();
        const jobKey  = $(el).attr("data-jk");

        if (!title || !jobKey) return;

        // RULE 2: Verify the skill actually appears in the title
        // (Indeed sometimes returns vaguely related results)
        const titleLower = title.toLowerCase();
        const skillLower = skill.toLowerCase();
        const isRelevant = titleLower.includes(skillLower)
          || titleLower.includes(skillLower.split(" ")[0]); // partial match ok

        if (!isRelevant) {
          console.log(`SKILL FILTER: Skipping "${title}" — doesn't match skill "${skill}"`);
          return;
        }

        jobs.push({
          title,
          company,
          location:        loc,
          url:             `https://in.indeed.com/viewjob?jk=${jobKey}`,
          postedAt:        parsedDate.timestamp,
          postedAtDisplay: rawDate,
          matchedSkill:    skill,
        });
      });

      console.log(`Indeed: ${jobs.length} fresh jobs for skill "${skill}"`);
      return jobs;
    }, 30000);
  } catch (err) {
    console.error(`Indeed failed for skill "${skill}":`, err);
    return [];
  }
}
```

### Internshala Adapter — Strict 24h + Skill Filter

```ts
// crawler/src/adapters/internshala.ts

export async function fetchInternshalaJobs(skill: string): Promise<any[]> {
  // Internshala supports date filter in URL
  const slug = skill.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
  const url  = `https://internshala.com/jobs/${slug}-jobs`
    + `?sort_by=recently_posted`;  // newest first

  const tryCheerio = async () => {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parseInternshala(await res.text(), skill);
  };

  const tryPuppeteer = async () => {
    return withPage(async (page) => {
      await page.goto(url, { waitUntil: "networkidle2", timeout: 25000 });
      return parseInternshala(await page.content(), skill);
    });
  };

  try {
    const jobs = await tryCheerio();
    if (jobs.length > 0) return jobs;
  } catch {}

  try {
    return await tryPuppeteer();
  } catch (err) {
    console.error(`Internshala failed for skill "${skill}":`, err);
    return [];
  }
}

function parseInternshala(html: string, skill: string): any[] {
  const $ = cheerio.load(html);
  const jobs: any[] = [];

  $(".individual_internship, .internship_meta").each((_, el) => {
    const rawDate = $(el)
      .find(".posted_by_container, .status-inactive, [class*='posted']")
      .first().text().trim();

    // RULE 1: Strict 24h check
    const parsedDate = parsePostedDate(rawDate);
    if (!parsedDate || !parsedDate.isWithin24Hours) return;

    const title   = $(el).find(".job-title, .profile").text().trim();
    const company = $(el).find(".company-name").text().trim();
    const loc     = $(el).find(".location_link, .locations").text().trim();
    const href    = $(el).find("a.view_detail_button, a[href*='/job-detail/']").attr("href") || "";
    const applyUrl = href.startsWith("http") ? href : `https://internshala.com${href}`;

    if (!title || !applyUrl) return;

    // RULE 2: Skill relevance check
    const titleLower = title.toLowerCase();
    const skillLower = skill.toLowerCase();
    if (!titleLower.includes(skillLower.split(" ")[0])) return;

    jobs.push({
      title,
      company,
      location:        loc || "India",
      url:             applyUrl,
      postedAt:        parsedDate.timestamp,
      postedAtDisplay: rawDate,
      matchedSkill:    skill,
    });
  });

  return jobs;
}
```

---

## Layer 4 — Pipeline: Strict Storage Rules

```ts
// crawler/src/pipeline.ts — updated upsert logic

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export async function runCrawl() {
  const skills = await extractSkillsFromDB();
  if (skills.length === 0) return;

  for (const skill of skills) {
    const [indeedJobs, internshalaJobs] = await Promise.allSettled([
      fetchIndeedJobs(skill),
      fetchInternshalaJobs(skill),
    ]);

    const allJobs = [
      ...(indeedJobs.status    === "fulfilled" ? indeedJobs.value    : []),
      ...(internshalaJobs.status === "fulfilled" ? internshalaJobs.value : []),
    ];

    for (const raw of allJobs) {
      // RULE 1: Final 24h gate before any DB write
      // Even if the adapter passed it, double-check here
      if (!raw.postedAt) {
        console.warn(`PIPELINE GATE: Job "${raw.title}" has no parsed date — skipped`);
        continue;
      }

      const ageMs = Date.now() - new Date(raw.postedAt).getTime();
      if (ageMs > TWENTY_FOUR_HOURS_MS) {
        console.warn(`PIPELINE GATE: Job "${raw.title}" is ${Math.floor(ageMs / 3600000)}h old — skipped`);
        continue;
      }

      // RULE 2: Final skill gate before DB write
      if (!raw.matchedSkill) {
        console.warn(`PIPELINE GATE: Job "${raw.title}" has no matched skill — skipped`);
        continue;
      }

      // Safe to write
      const urlHash = hashUrl(raw.url);
      await Job.findOneAndUpdate(
        { urlHash },
        {
          $set: {
            title:           raw.title,
            company:         raw.company,
            location:        raw.location,
            applyUrl:        raw.url,
            source:          "careers",
            matchedSkill:    raw.matchedSkill,    // which skill matched
            postedAtDate:    raw.postedAt,        // exact timestamp
            postedAtDisplay: raw.postedAtDisplay, // "2 hours ago" string for UI
            fetchedAt:       new Date(),
            isActive:        true,
            expiresAt:       new Date(Date.now() + TWENTY_FOUR_HOURS_MS), // auto-expire
          },
        },
        { upsert: true, new: true }
      );
    }

    // Delay between skills — be polite to target servers
    await new Promise(r => setTimeout(r, 2500));
  }

  // Hard-expire any job older than 24 hours in the DB
  // This catches jobs that were stored correctly but have since aged out
  const cutoff = new Date(Date.now() - TWENTY_FOUR_HOURS_MS);
  const expired = await Job.updateMany(
    {
      source:      "careers",
      postedAtDate: { $lt: cutoff },
      isActive:    true,
    },
    { $set: { isActive: false } }
  );

  console.log(`Expired ${expired.modifiedCount} jobs older than 24 hours`);
}
```

---

## Layer 5 — MongoDB Schema Updates

### Add `expiresAt` TTL index to auto-delete stale jobs

```ts
// crawler/src/models/Job.ts — add these fields and indexes

const JobSchema = new Schema({
  // ... existing fields ...

  matchedSkill:    { type: String },          // which user skill triggered this fetch
  postedAtDate:    { type: Date },            // parsed absolute timestamp
  postedAtDisplay: { type: String },          // raw string e.g. "2 hours ago"
  expiresAt:       { type: Date, index: true }, // TTL field

  // Existing fields, confirmed required:
  isActive:        { type: Boolean, default: true },
  fetchedAt:       { type: Date, default: Date.now },
  source:          { type: String },
});

// Auto-delete documents from MongoDB when expiresAt passes
// MongoDB TTL index — runs every 60 seconds, deletes expired docs automatically
// This is the last line of defense — nothing older than 24h stays in the DB
JobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// For fast 24h queries on the API side
JobSchema.index({ postedAtDate: -1, isActive: 1, source: 1 });
JobSchema.index({ matchedSkill: 1, postedAtDate: -1 });
```

Run the migration script once to apply indexes to existing collection:
```ts
// scripts/add-recency-indexes.ts
await Job.collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
await Job.collection.createIndex({ postedAtDate: -1, isActive: 1, source: 1 });
await Job.collection.createIndex({ matchedSkill: 1, postedAtDate: -1 });
console.log("Recency indexes created");
```

---

## Layer 6 — API Route Enforcement (`/api/jobs`)

The Vercel API must also enforce both rules on every response:

```ts
// src/app/api/jobs/route.ts — update the query builder

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

// Always apply 24h filter for "careers" source
// For other sources (aggregator, wellfound) apply only if datePosted=24h is set
const cutoff24h = new Date(Date.now() - TWENTY_FOUR_HOURS_MS);

// Build the source-aware recency filter
let recencyFilter: any = {};

if (source.includes("careers")) {
  // RULE 1: careers source ALWAYS filtered to 24h — non-negotiable
  recencyFilter = {
    $or: [
      // careers jobs: strictly 24h
      { source: "careers",  postedAtDate: { $gte: cutoff24h } },
      // other sources: use their own date filter if requested
      { source: { $ne: "careers" } },
    ],
  };
}

// RULE 2: if skills are in the DB, filter by matchedSkill
const userSkills = await getUserSkillsFromSession(req); // from Clerk session
let skillFilter: any = {};

if (userSkills.length > 0) {
  skillFilter = {
    $or: [
      { matchedSkill: { $in: userSkills.map(s => new RegExp(s, "i")) } },
      { skills:       { $in: userSkills.map(s => new RegExp(s, "i")) } },
    ],
  };
}

// Add to the main where clause
const where: any = {
  isActive: true,
  ...recencyFilter,
  ...(Object.keys(skillFilter).length > 0 ? skillFilter : {}),
  // ... rest of existing filters
};
```

Add `postedAtDate` to the sort so newest jobs always appear first:
```ts
const sort: any = sortBy === "salaryMin"
  ? { salaryMin: order === "asc" ? 1 : -1 }
  : { postedAtDate: -1 };   // default: newest first
```

Add `freshness` metadata to the API response:
```ts
return Response.json({
  success: true,
  data:    jobs,
  total,
  page,
  totalPages,
  sourceCounts,
  meta: {
    filteredTo24h: true,              // tell frontend this is enforced
    oldestJobAt:   jobs.at(-1)?.postedAtDate ?? null,
    newestJobAt:   jobs.at(0)?.postedAtDate  ?? null,
    skillsUsed:    userSkills,        // which skills were used to filter
  },
});
```

---

## Layer 7 — Frontend Display Enforcement

### Show "Posted X hours ago" — not relative noise

```tsx
// src/components/job-card.tsx — add freshness display

function FreshnessTag({ postedAt }: { postedAt: string | Date | null }) {
  if (!postedAt) return null;

  const date  = new Date(postedAt);
  const hours = Math.floor((Date.now() - date.getTime()) / 3600000);
  const mins  = Math.floor((Date.now() - date.getTime()) / 60000);

  const label =
    mins < 60  ? `${mins}m ago` :
    hours < 24 ? `${hours}h ago` :
    null; // if null, something slipped through — don't show

  if (!label) return null;

  return (
    <span className={`freshness-tag ${hours < 3 ? "very-fresh" : "fresh"}`}>
      🟢 {label}
    </span>
  );
}
```

Color the freshness badge:
```css
.freshness-tag         { color: #16a34a; font-size: 12px; font-weight: 500; }
.freshness-tag.very-fresh { color: #15803d; font-weight: 700; }
```

### Show a "24h only" banner on the careers tab

```tsx
// In the Company Careers tab header

<div className="recency-banner">
  <span className="dot pulse" />
  Showing jobs posted in the last 24 hours · Matched to your skills ·
  Updated every 6 hours
  {meta?.skillsUsed?.length > 0 && (
    <span className="skills-used">
      Skills: {meta.skillsUsed.join(", ")}
    </span>
  )}
</div>
```

### Block display of any job that slips past the API

```tsx
// Defensive client-side 24h filter — last line of defense
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

const validJobs = jobs.filter(job => {
  if (!job.postedAtDate) return false; // no date = reject
  const age = Date.now() - new Date(job.postedAtDate).getTime();
  return age <= TWENTY_FOUR_HOURS_MS;
});

// If this number differs from jobs.length, something bypassed the rules
if (validJobs.length !== jobs.length) {
  console.warn(
    `CLIENT FILTER: Removed ${jobs.length - validJobs.length} jobs ` +
    `that were older than 24h. Check API or pipeline rules.`
  );
}
```

---

## Layer 8 — GitHub Actions: Run Every 3 Hours (Not 6)

Since we're targeting 24-hour freshness, running every 6 hours means
jobs can be up to 6 hours stale. Tighten the crawl cadence:

```yaml
# .github/workflows/crawl-jobs.yml

on:
  schedule:
    - cron: "0 */3 * * *"   # every 3 hours — 8 runs/day
                              # each run: ~6 min GitHub Actions time
                              # monthly: ~48 min — well within free 2000 min limit
  workflow_dispatch:
```

Also update the pipeline cooldown to match:
```ts
const COOLDOWN_MS = 3 * 60 * 60 * 1000; // 3 hours — matches cron cadence
```

---

## Layer 9 — Logging: Track Freshness Compliance

```ts
// crawler/src/pipeline.ts — enhanced FetchLog

await FetchLog.create({
  source:        "careers",
  status:        errors.length === 0 ? "success" : "partial",
  jobsAdded,
  jobsUpdated,
  jobsExpired:   expired.modifiedCount,
  skillsUsed:    skills,               // which skills were crawled
  jobsRejected: {
    noDate:      rejectedNoDate,       // count rejected for missing date
    tooOld:      rejectedTooOld,       // count rejected for age > 24h
    noSkillMatch: rejectedNoSkill,     // count rejected for skill mismatch
  },
  oldestJobStored: oldestDate,         // timestamp of oldest job that passed
  newestJobStored: newestDate,         // timestamp of newest job stored
  crawledAt:     new Date(),
});
```

---

## Enforcement Summary — All Layers

```
Layer              Rule 1 (24h)                   Rule 2 (Skills)
────────────────────────────────────────────────────────────────────
URL construction   f_TPR=r86400 param (Indeed)     Skill as search term
Adapter extraction parsePostedDate() → reject old  Title skill match check
Pipeline gate      Age check before DB write        matchedSkill required
MongoDB TTL index  Auto-deletes after 24h           matchedSkill field stored
/api/jobs route    postedAtDate >= 24h ago filter   skillFilter on matchedSkill
Frontend display   Client-side age filter           skillsUsed shown in banner
────────────────────────────────────────────────────────────────────
Total layers:      6                                5
```

If a job passes all 6 recency checks and all 5 skill checks — it's
displayed. If it fails any single check at any layer — it's discarded.
This is the standard.

---

## What Changes in the Existing Option B Files

```
FILE                              CHANGE
────────────────────────────────────────────────────────────
crawler/src/pipeline.ts           Use extractSkillsFromDB(), add gates
crawler/src/routes/crawl.ts       Remove external keyword input, 3h cooldown
crawler/src/browser-pool.ts       Unchanged
crawler/src/adapters/indeed.ts    Add f_TPR=r86400 URL param + date parse
crawler/src/adapters/internshala  Add date parse + skill title check
crawler/src/models/Job.ts         Add expiresAt TTL index + matchedSkill field
crawler/src/utils/                NEW: parse-posted-date.ts
crawler/src/skills.ts             NEW: extractSkillsFromDB()
scripts/add-recency-indexes.ts    NEW: one-time migration
.github/workflows/crawl-jobs.yml  Change schedule: */6 → */3
src/app/api/jobs/route.ts         Add 24h + skill filters to query
src/components/job-card.tsx       Add FreshnessTag component
src/app/jobs/page.tsx             Add 24h banner + client-side filter guard
```

---

## Zero Extra Cost Confirmation

```
extractSkillsFromDB()  → MongoDB Atlas read (free, minimal)
f_TPR=r86400 param     → URL param, no extra requests
parsePostedDate()      → pure JS, no API
TTL index              → MongoDB Atlas native, free
GitHub Actions */3     → 48 runs × 1 min = 48 min/month (free tier: 2000)
Everything else        → unchanged from Option B
────────────────────────────────────────────────
Total additional cost  → $0
```
