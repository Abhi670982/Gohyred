import assert from "assert";
import {
  parseSitesArg,
  partitionSites,
  parseJobSpyPostedDate,
  evaluateFreshness,
  normalizeJobSpyJob,
  emptyRejectionCounter,
  tallyRejection,
  totalRejections,
  toRelativeDisplay,
  formatCrawlSummary,
  SUPPORTED_JOBSPY_SITES,
  JOBSPY_FRESHNESS_DAYS,
  type SiteReport,
  type SiteCardAccounting,
} from "@/lib/crawler-orchestrator/jobspy-normalize";
import { JobSpyError } from "@/lib/crawler-orchestrator/jobspy-errors";

/**
 * Pure unit tests for the JobSpy normalization core: site handling, date
 * parsing, the freshness rule, per-job validation, dedup keys and reporting.
 *
 * No network, no database, no Python. All timestamps are injected.
 *
 *   npx tsx tests/unit/jobspy-normalize.test.ts
 */

let failures = 0;
let checks = 0;

function check(label: string, fn: () => void) {
  checks++;
  try {
    fn();
  } catch (err: any) {
    failures++;
    console.error(`  FAIL: ${label}\n        ${err?.message ?? err}`);
  }
}

const NOW = Date.parse("2026-09-28T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

console.log("=== JOBSPY NORMALIZATION TESTS ===\n");

// ── Site list handling ─────────────────────────────────────────────────────

check("parseSitesArg normalizes case, whitespace and duplicates", () => {
  assert.deepStrictEqual(
    parseSitesArg(" Indeed , linkedin ,indeed, GLASSDOOR "),
    ["indeed", "linkedin", "glassdoor"]
  );
  assert.deepStrictEqual(parseSitesArg(""), []);
  assert.deepStrictEqual(parseSitesArg(null), []);
  assert.deepStrictEqual(parseSitesArg(undefined), []);
});

check("partitionSites keeps supported boards and flags unknown ones", () => {
  const { supported, unsupported } = partitionSites([
    "indeed", "linkedin", "glassdoor", "zip_recruiter", "google", "monster",
  ]);
  // The five boards from the production command are all accepted by JobSpy
  // 1.1.82 -- including google, which is accepted but returns nothing.
  assert.deepStrictEqual(supported, ["indeed", "linkedin", "glassdoor", "zip_recruiter", "google"]);
  assert.deepStrictEqual(unsupported, ["monster"]);
});

check("an unknown site can never reach scrape_jobs (KeyError guard)", () => {
  // scrape_jobs resolves names via Site[NAME.upper()] and raises KeyError for
  // anything else, aborting the whole batch.
  for (const site of ["monster", "OLX", "naukri_com", ""]) {
    const { supported } = partitionSites([site]);
    if (site) assert.ok(!supported.includes(site), `${site} must not be scrapable`);
  }
  assert.ok(SUPPORTED_JOBSPY_SITES.includes("indeed"));
  assert.ok(SUPPORTED_JOBSPY_SITES.includes("naukri"));
});

// ── Date parsing ───────────────────────────────────────────────────────────

check("date-only strings are read as UTC midnight, not local midnight", () => {
  const parsed = parseJobSpyPostedDate("2026-09-28", NOW);
  assert.strictEqual(parsed.status, "ok");
  assert.strictEqual(parsed.iso, "2026-09-28T00:00:00.000Z");
});

check("naive datetimes (JobSpy's actual payload) are read as UTC", () => {
  // This is the regression: JobSpy serialises pandas Timestamps WITHOUT a zone.
  // `new Date("2026-09-28T00:00:00.000")` would be local midnight, which in IST
  // is 5h30m earlier and could push a fresh job past the 30-day boundary.
  const parsed = parseJobSpyPostedDate("2026-09-28T00:00:00.000", NOW);
  assert.strictEqual(parsed.status, "ok");
  assert.strictEqual(parsed.iso, "2026-09-28T00:00:00.000Z");
});

check("explicit UTC designator is honoured", () => {
  const parsed = parseJobSpyPostedDate("2026-09-28T00:00:00.000Z", NOW);
  assert.strictEqual(parsed.iso, "2026-09-28T00:00:00.000Z");
});

check("explicit offsets are honoured", () => {
  const parsed = parseJobSpyPostedDate("2026-09-28T05:30:00+05:30", NOW);
  assert.strictEqual(parsed.iso, "2026-09-28T00:00:00.000Z");
});

check("missing and unparseable dates are distinguished", () => {
  assert.strictEqual(parseJobSpyPostedDate(null, NOW).status, "missing");
  assert.strictEqual(parseJobSpyPostedDate(undefined, NOW).status, "missing");
  assert.strictEqual(parseJobSpyPostedDate("   ", NOW).status, "missing");
  assert.strictEqual(parseJobSpyPostedDate("not a date at all", NOW).status, "invalid");
  assert.strictEqual(parseJobSpyPostedDate({ nope: 1 }, NOW).status, "invalid");
});

check("relative board text still resolves via the shared strict parser", () => {
  const parsed = parseJobSpyPostedDate("3 days ago", NOW);
  assert.strictEqual(parsed.status, "ok");
  assert.strictEqual(parsed.iso, new Date(NOW - 3 * DAY).toISOString());

  const today = parseJobSpyPostedDate("Today", NOW);
  assert.strictEqual(today.status, "ok");
});

check("posted-date resolution depends only on the reference clock, not wall time", () => {
  // `parseJobSpyPostedDate` anchors relative text to `Date.now()` and then
  // shifts it onto the caller's reference clock. If that shift ever leaked the
  // real clock, the 30-day freshness rule would flip with the time of day, so
  // midnight, date boundaries and a month rollover are all exercised here.
  const refs = [
    "2026-09-28T12:00:00.000Z",
    "2026-09-28T00:00:00.000Z",
    "2026-09-28T23:59:59.999Z",
    "2026-10-01T00:00:00.000Z",
    "2026-03-01T00:00:00.000Z",
    "2027-01-01T00:00:00.000Z",
  ];
  for (const iso of refs) {
    const ref = Date.parse(iso);
    const parsed = parseJobSpyPostedDate("3 days ago", ref);
    assert.strictEqual(parsed.iso, new Date(ref - 3 * DAY).toISOString(), `ref ${iso}`);
  }
});

check("a job exactly 30 days old stays valid at every time of day", () => {
  // The boundary is the whole point of the freshness rule, so it must not be
  // sensitive to the hour the crawl happens to run.
  for (const iso of [
    "2026-09-28T00:00:00.000Z",
    "2026-09-28T12:00:00.000Z",
    "2026-09-28T23:59:59.999Z",
  ]) {
    const ref = Date.parse(iso);
    const edge = new Date(ref - 30 * DAY);
    const verdict = evaluateFreshness({ status: "ok", date: edge, iso: edge.toISOString() }, ref);
    assert.strictEqual(verdict, "valid", `exact 30d boundary must be valid at ${iso}`);
  }
});

check("epoch-millisecond dates are accepted", () => {
  const parsed = parseJobSpyPostedDate(NOW, NOW);
  assert.strictEqual(parsed.status, "ok");
  assert.strictEqual(parsed.iso, new Date(NOW).toISOString());
});

// ── Freshness rule (business requirement preserved) ────────────────────────

check("a job inside the window is valid", () => {
  const parsed = parseJobSpyPostedDate("2026-09-20T00:00:00.000", NOW);
  assert.strictEqual(evaluateFreshness(parsed, NOW), "valid");
});

check("a job exactly at the boundary is valid (>= window)", () => {
  const boundary = new Date(NOW - JOBSPY_FRESHNESS_DAYS * DAY).toISOString();
  const parsed = parseJobSpyPostedDate(boundary, NOW);
  assert.strictEqual(evaluateFreshness(parsed, NOW), "valid");
});

check("a job beyond 30 days is expired", () => {
  const old = new Date(NOW - (JOBSPY_FRESHNESS_DAYS * DAY + 1)).toISOString();
  const parsed = parseJobSpyPostedDate(old, NOW);
  assert.strictEqual(evaluateFreshness(parsed, NOW), "expired");
});

check("the 30-day product rule is unchanged", () => {
  assert.strictEqual(JOBSPY_FRESHNESS_DAYS, 30);
});

// ── Job normalization / validation ─────────────────────────────────────────

const baseJob = {
  id: "in-abc123",
  site: "indeed",
  title: "Software Engineer",
  company: "Acme Corp",
  location: "Gurugram, Haryana, India",
  job_url: "https://in.indeed.com/viewjob?jk=abc123",
  date_posted: "2026-09-25T00:00:00.000",
  job_type: "fulltime",
  is_remote: false,
  description: "Build things",
};

check("a well-formed job normalizes and keeps source attribution", () => {
  const result = normalizeJobSpyJob(baseJob, NOW);
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.strictEqual(result.job.source, "indeed");
  assert.strictEqual(result.job.sourceId, "in-abc123");
  assert.strictEqual(result.job.postedAtIso, "2026-09-25T00:00:00.000Z");
  assert.ok(result.job.identity.fingerprint.length > 0);
  assert.ok(result.job.dedupeHash.length > 0);
});

check("missing title is rejected with an explicit reason", () => {
  const result = normalizeJobSpyJob({ ...baseJob, title: "  " }, NOW);
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.reason, "missing_title");
});

check("missing company is rejected with an explicit reason", () => {
  const result = normalizeJobSpyJob({ ...baseJob, company: undefined }, NOW);
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.reason, "missing_company");
});

check("a job with no site is rejected, never filed under 'indeed'", () => {
  // Defaulting to "indeed" would give a LinkedIn posting Indeed's source,
  // producing a second row for a job already stored under LinkedIn.
  const result = normalizeJobSpyJob({ ...baseJob, site: undefined }, NOW);
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.reason, "missing_site");
});

check("source is lowercased so identity keys stay stable", () => {
  const result = normalizeJobSpyJob({ ...baseJob, site: "LinkedIn" }, NOW);
  assert.ok(result.ok);
  if (result.ok) assert.strictEqual(result.job.source, "linkedin");
});

check("missing date and unparseable date are separate reasons", () => {
  const missing = normalizeJobSpyJob({ ...baseJob, date_posted: null }, NOW);
  assert.ok(!missing.ok);
  if (!missing.ok) assert.strictEqual(missing.reason, "missing_date");

  const garbage = normalizeJobSpyJob({ ...baseJob, date_posted: "sometime soon" }, NOW);
  assert.ok(!garbage.ok);
  if (!garbage.ok) assert.strictEqual(garbage.reason, "invalid_date");
});

check("an expired job is rejected as expired, not as a date error", () => {
  const old = new Date(NOW - 40 * DAY).toISOString();
  const result = normalizeJobSpyJob({ ...baseJob, date_posted: old }, NOW);
  assert.ok(!result.ok);
  if (!result.ok) assert.strictEqual(result.reason, "expired");
});

check("identical postings from different boards keep different identity", () => {
  // Cross-board identity is the fingerprint (company+title+location+type); the
  // per-source key must stay distinct so each board's row is attributable.
  const indeed = normalizeJobSpyJob(baseJob, NOW);
  const linkedin = normalizeJobSpyJob(
    {
      ...baseJob,
      id: "4123456789",
      site: "linkedin",
      job_url: "https://www.linkedin.com/jobs/view/4123456789",
    },
    NOW
  );
  assert.ok(indeed.ok && linkedin.ok);
  if (!indeed.ok || !linkedin.ok) return;
  assert.notStrictEqual(indeed.job.identity.sourceJobKey, linkedin.job.identity.sourceJobKey);
  assert.strictEqual(
    indeed.job.identity.fingerprint,
    linkedin.job.identity.fingerprint,
    "same real-world posting must share the cross-source fingerprint"
  );
});

check("the same board posting normalizes to a stable dedupeHash", () => {
  const a = normalizeJobSpyJob(baseJob, NOW);
  const b = normalizeJobSpyJob({ ...baseJob }, NOW);
  assert.ok(a.ok && b.ok);
  if (a.ok && b.ok) assert.strictEqual(a.job.dedupeHash, b.job.dedupeHash);
});

check("a genuinely different job gets a different dedupeHash", () => {
  const a = normalizeJobSpyJob(baseJob, NOW);
  const b = normalizeJobSpyJob({ ...baseJob, title: "Data Analyst", id: "in-zzz" }, NOW);
  assert.ok(a.ok && b.ok);
  if (a.ok && b.ok) assert.notStrictEqual(a.job.dedupeHash, b.job.dedupeHash);
});

check("a job with no id still normalizes (dedupes by URL + hash)", () => {
  const result = normalizeJobSpyJob({ ...baseJob, id: null }, NOW);
  assert.ok(result.ok);
  if (result.ok) {
    assert.strictEqual(result.job.sourceId, null);
    assert.ok(result.job.applyUrl.includes("indeed.com"));
  }
});

// ── Rejection tallying ─────────────────────────────────────────────────────

check("rejection counters accumulate and total correctly", () => {
  const counter = emptyRejectionCounter();
  tallyRejection(counter, "missing_company");
  tallyRejection(counter, "missing_company");
  tallyRejection(counter, "expired");
  assert.strictEqual(counter.missing_company, 2);
  assert.strictEqual(counter.expired, 1);
  assert.strictEqual(totalRejections(counter), 3);
});

check("relative display labels are correct", () => {
  assert.strictEqual(toRelativeDisplay(new Date(NOW), NOW), "Today");
  assert.strictEqual(toRelativeDisplay(new Date(NOW - DAY), NOW), "Yesterday");
  assert.strictEqual(toRelativeDisplay(new Date(NOW - 5 * DAY), NOW), "5 days ago");
});

// ── Reporting ──────────────────────────────────────────────────────────────

const summaryInput = {
  mode: "DRY-RUN" as const,
  sitesRequested: ["indeed", "linkedin", "zip_recruiter", "google"],
  siteReports: [
    { site: "indeed", status: "ok" as const, rawCount: 5, acceptedCount: 4 },
    { site: "linkedin", status: "ok" as const, rawCount: 5, acceptedCount: 5 },
    {
      site: "zip_recruiter",
      status: "failed" as const,
      rawCount: 0,
      acceptedCount: 0,
      error: "HTTP 403 (bot protection)",
      errorCode: "SITE_FAILED" as const,
    },
    {
      site: "google",
      status: "empty" as const,
      rawCount: 0,
      acceptedCount: 0,
      error: "JobSpy 1.1.82 Google selector no longer matches Google Jobs markup.",
    },
  ],
  rawJobs: 10,
  validJobs: 9,
  rejections: { ...emptyRejectionCounter(), missing_company: 1 },
  workerRejections: { ...emptyRejectionCounter(), missing_title: 0, missing_company: 1, missing_site: 0, missing_date: 0, invalid_date: 0, expired: 0 },
  duplicatesInDb: 2,
  duplicatesInBatch: 1,
  jobsWritten: 0,
  failedConfigs: [] as string[],
};

check("a partially successful crawl is reported as PARTIAL, not SUCCESS", () => {
  const out = formatCrawlSummary(summaryInput);
  assert.match(out, /Overall status\s+: PARTIAL/);
  assert.ok(!/Overall status\s+: SUCCESS/.test(out));
});

check("per-site counts and failure reasons are all present", () => {
  const out = formatCrawlSummary(summaryInput);
  for (const label of ["indeed", "linkedin", "zip_recruiter", "google"]) {
    assert.ok(out.includes(label), `missing site row for ${label}`);
  }
  assert.match(out, /zip_recruiter\s+FAILED/);
  assert.match(out, /HTTP 403 \(bot protection\)/);
  assert.match(out, /Raw jobs\s+: 10/);
  assert.match(out, /Valid jobs\s+: 9/);
  // Both rejection stages must be reported: the Python worker applies the same
  // rules first, so a run that dropped rows must never print a lone "0 rejected".
  assert.match(out, /Rejected \(worker\)\s+: 1/);
  assert.match(out, /Rejected \(pipeline\): 1/);
  assert.match(out, /Duplicates in DB\s+: 2/);
  assert.match(out, /Duplicates in run\s+: 1/);
  assert.match(out, /Jobs written\s+: 0/);
  assert.match(out, /Sites empty\s+: 1 \[google\]/);
});

check("a crawl that retrieved nothing is FAILED, never SUCCESS", () => {
  const out = formatCrawlSummary({
    ...summaryInput,
    rawJobs: 0,
    validJobs: 0,
    siteReports: [
      { site: "zip_recruiter", status: "failed", rawCount: 0, acceptedCount: 0, error: "HTTP 403" },
    ] as SiteReport[],
  });
  assert.match(out, /Overall status\s+: FAILED/);
});

check("an entirely healthy crawl is SUCCESS", () => {
  const out = formatCrawlSummary({
    ...summaryInput,
    siteReports: [
      { site: "indeed", status: "ok", rawCount: 5, acceptedCount: 5 },
      { site: "linkedin", status: "ok", rawCount: 5, acceptedCount: 5 },
    ] as SiteReport[],
  });
  assert.match(out, /Overall status\s+: SUCCESS/);
  assert.match(out, /Failure reasons\s+: None/);
});

check("the summary never leaks secrets, URLs or env values", () => {
  const out = formatCrawlSummary(summaryInput);
  for (const secretMarker of [
    "DATABASE_URL",
    "postgresql://",
    "password",
    "proxy",
    "cookie",
    "authorization",
    "Bearer",
    "api_key",
    "sk-",
  ]) {
    assert.ok(!out.toLowerCase().includes(secretMarker.toLowerCase()), `summary leaked "${secretMarker}"`);
  }
});

// ── Error taxonomy ─────────────────────────────────────────────────────────

check("error codes are distinct and operator strings carry the remedy", () => {
  const err = new JobSpyError("SITE_FAILED", "glassdoor returned 403", {
    site: "glassdoor",
    remedy: "Configure a proxy or accept the site as unavailable.",
  });
  const rendered = err.toOperatorString();
  assert.match(rendered, /^SITE_FAILED \[site=glassdoor\]: glassdoor returned 403/);
  assert.match(rendered, /Fix: Configure a proxy/);
});

// ── Location handling (no accidental exclusion) ────────────────────────────

check("Gurugram / Gurgaon / India locations are preserved verbatim", () => {
  for (const location of ["Gurugram", "Gurgaon", "Gurugram, Haryana, India", "DL, IN", "Remote"]) {
    const result = normalizeJobSpyJob({ ...baseJob, location }, NOW);
    assert.ok(result.ok, `location "${location}" must not be rejected`);
    if (result.ok) assert.strictEqual(result.job.location, location);
  }
});

check("an empty location does not reject the job", () => {
  const result = normalizeJobSpyJob({ ...baseJob, location: "" }, NOW);
  assert.ok(result.ok, "location must not be a rejection reason");
});

// ─── Glassdoor card + request accounting ─────────────────────────────────────
// A thin Glassdoor result is only actionable if the report says whether the page
// was thin, blocked, or full of cards that failed validation.

check("card and request accounting is rendered per site", () => {
  const out = formatCrawlSummary({
    mode: "DRY-RUN",
    sitesRequested: ["glassdoor"],
    rawJobs: 2,
    validJobs: 2,
    rejections: emptyRejectionCounter(),
    workerRejections: emptyRejectionCounter(),
    duplicatesInDb: 0,
    duplicatesInBatch: 0,
    jobsWritten: 0,
    failedConfigs: [],
    siteReports: [
      {
        site: "glassdoor",
        status: "ok",
        rawCount: 2,
        acceptedCount: 2,
        pageState: "results",
        cards: {
          raw: 30,
          unique: 30,
          examined: 30,
          valid: 2,
          duplicates: 0,
          rejected: { stale: 24, location_mismatch: 4 },
        },
        requests: {
          browserLaunches: 1,
          contexts: 1,
          pages: 1,
          navigations: 2,
          retries: 1,
          challengeWaits: 1,
          loadMoreFetches: 0,
        },
      },
    ],
  });

  assert.match(out, /glassdoor\s+SUCCESS\s+raw=2 valid=2 state=results/);
  assert.match(out, /cards: raw=30 unique=30 examined=30 valid=2 dupes=0/);
  // Both rejection reasons must be visible: they are the difference between
  // "Glassdoor has no jobs" and "Glassdoor only had old/US jobs".
  assert.match(out, /rejected: stale=24 location_mismatch=4/);
  assert.match(out, /requests: navs=2 retries=1 challenge_waits=1 load_more=0/);
  // One browser/context/page per scrape is part of the cost guarantee.
  assert.match(out, /browsers=1 contexts=1 pages=1/);
});

check("sites without accounting keep the original one-line form", () => {
  const out = formatCrawlSummary({ ...summaryInput } as never);
  assert.match(out, /indeed\s+SUCCESS\s+raw=5 valid=4/);
  assert.ok(!/cards:/.test(out), "sites that report no accounting must not print an empty line");
  assert.ok(!/requests:/.test(out), "sites that report no accounting must not print an empty line");
});

check("card counts reconcile: raw = duplicates + unique, and examined = rejections + valid", () => {
  // A run where validation stopped early is the case that used to make the
  // numbers look wrong: 30 unique cards, 5 examined, 2 valid, 3 rejected. Without
  // `examined` there was no way to tell the 25 unexamined cards from a bug, so
  // the invariant is deliberately only `unique >= examined` and not equality.
  const cases: Array<SiteCardAccounting> = [
    { raw: 30, unique: 30, examined: 30, valid: 2, duplicates: 0, rejected: { stale: 24, location_mismatch: 4 } },
    { raw: 30, unique: 30, examined: 5, valid: 2, duplicates: 0, rejected: { stale: 3 } },
    { raw: 30, unique: 16, examined: 5, valid: 2, duplicates: 14, rejected: { stale: 3 } },
    { raw: 30, unique: 30, examined: 0, valid: 0, duplicates: 0, rejected: {} },
  ];
  for (const cards of cases) {
    const dropped = Object.values(cards.rejected).reduce((a, b) => a + b, 0);
    assert.strictEqual(
      cards.raw,
      cards.duplicates + cards.unique,
      `every card is either a duplicate or unique: ${JSON.stringify(cards)}`
    );
    assert.ok(
      cards.examined <= cards.unique,
      `examined cannot exceed unique: ${JSON.stringify(cards)}`
    );
    assert.strictEqual(
      cards.examined,
      dropped + cards.valid,
      `examined must equal rejections + valid: ${JSON.stringify(cards)}`
    );
    assert.ok(cards.valid <= cards.examined, "valid cannot exceed examined");
  }
});

console.log(`\n=== ${checks - failures}/${checks} checks passed ===`);
if (failures > 0) {
  console.error(`${failures} check(s) FAILED`);
  process.exit(1);
}
