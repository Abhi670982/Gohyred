import assert from "assert";
import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { tryResolveJobSpyPython } from "@/lib/crawler-orchestrator/jobspy-env";

/**
 * Unit tests for the Glassdoor scraper's pure logic.
 *
 * The scraper lives in Python, so these tests drive the pinned interpreter and
 * assert on the values it computes rather than re-implementing them in
 * TypeScript. The driver emits one JSON object, keeping a failure readable in
 * this file. No Python test framework is required (standard library only).
 *
 * A missing venv is reported as skipped rather than failed: the environment is
 * created by `npm run jobspy:setup` and is not present in every checkout.
 *
 *   npx tsx tests/unit/glassdoor-scraper.test.ts
 */

const DRIVER = path.resolve("tests/unit/glassdoor-helpers.py");
const SCRAPER = path.resolve("scripts/crawler/jobspy_crawler.py");

let failures = 0;
let checks = 0;
let skipped = false;

function check(label: string, fn: () => void) {
  checks++;
  try {
    fn();
  } catch (err: any) {
    failures++;
    console.error(`  FAIL: ${label}\n        ${err?.message ?? err}`);
  }
}

console.log("=== GLASSDOOR SCRAPER TESTS ===\n");

// ─── Selector contract ────────────────────────────────────────────────────────
// The page-side JavaScript and the Python-side challenge/state checks must agree
// on the same stable hooks. Glassdoor's CSS module class names are content
// hashed per build, so `data-test` attributes are the contract; if either side
// drifts, a working page is silently classified as empty.
const scraperSource = fs.readFileSync(SCRAPER, "utf8");

check("extractor anchors on data-jobid (one card per posting)", () => {
  assert.ok(
    scraperSource.includes('li[data-jobid], article[data-jobid]'),
    "extractor must select real posting cards via data-jobid",
  );
  assert.ok(
    !scraperSource.includes('[class*="jobCard"], [class*="JobCard"]'),
    "extractor must not fall back to hashed class selectors for card roots",
  );
});

check("extractor prefers stable data-test hooks", () => {
  for (const hook of [
    'a[data-test="job-title"]',
    '[data-test="emp-location"]',
    '[data-test="job-age"]',
  ]) {
    assert.ok(scraperSource.includes(hook), `extractor must use ${hook}`);
  }
});

check("challenge and empty-page detection use the same hooks as the extractor", () => {
  assert.ok(
    scraperSource.includes('locator("[data-jobid]")'),
    "card count must be derived from data-jobid",
  );
  assert.ok(
    scraperSource.includes('[data-test="load-more"]'),
    "pagination must gate on the real load-more control",
  );
});

check("location is never replaced by the requested location", () => {
  assert.ok(
    !/"location":\s*raw\.get\("location"\)\s+or\s+location/.test(scraperSource),
    "the requested location must not stand in for a card with no location",
  );
  assert.ok(
    scraperSource.includes('"location":    card_location,'),
    "the parsed card location must be the job location",
  );
});

check("request budget is a hard ceiling", () => {
  assert.match(scraperSource, /GLASSDOOR_MAX_ATTEMPTS = \d+/);
  assert.match(scraperSource, /GLASSDOOR_MAX_LOAD_MORE = \d+/);
  assert.ok(
    !scraperSource.includes("while True"),
    "scraper must not contain an unbounded retry loop",
  );
});

// ─── Python-side behaviour ────────────────────────────────────────────────────
const resolved = tryResolveJobSpyPython({ repoRoot: process.cwd(), platform: process.platform });
const python = resolved?.path ?? null;

if (!python) {
  skipped = true;
  console.log("  SKIP: no JobSpy venv found. Run `npm run jobspy:setup` first.\n");
} else {
  const run = spawnSync(python, [DRIVER], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });

  check("driver exits cleanly", () => {
    assert.strictEqual(run.status, 0, `driver failed: ${run.stderr}`);
  });

  let data: any = {};
  if (run.status === 0) {
    try {
      data = JSON.parse(run.stdout.trim());
    } catch {
      // handled by the assertion below
    }
    check("driver emits JSON", () => {
      assert.ok(Object.keys(data).length > 0, "driver produced no JSON");
    });
  }

  const o = data.country_origins ?? {};
  check("India resolves to the .co.in origin", () => {
    assert.strictEqual(o.india, "https://www.glassdoor.co.in/");
  });
  check("USA resolves to the .com origin", () => {
    assert.strictEqual(o.usa, "https://www.glassdoor.com/");
  });
  check("UK resolves to the .co.uk origin", () => {
    assert.strictEqual(o.uk, "https://www.glassdoor.co.uk/");
  });
  check("unknown country falls back to the .com origin", () => {
    assert.strictEqual(o.unknown, "https://www.glassdoor.com/");
    assert.strictEqual(o.none, "https://www.glassdoor.com/");
  });

  const u = data.search_urls ?? {};
  check("search URL uses the country origin", () => {
    assert.ok(
      String(u.in_gurgaon).startsWith("https://www.glassdoor.co.in/Job/"),
      `expected .co.in search URL, got ${u.in_gurgaon}`,
    );
    assert.ok(
      String(u.us_gurugram).startsWith("https://www.glassdoor.com/Job/"),
      `expected .com search URL, got ${u.us_gurugram}`,
    );
    assert.ok(String(u.page2).includes("?p=2"), "page 2 must carry the page cursor");
  });

  const c = data.canonical ?? {};
  check("tracking parameters are dropped and the host pinned", () => {
    assert.strictEqual(
      c.tracking_stripped,
      "https://www.glassdoor.com/job-listing/x-acme-JV_KO0,1.htm",
    );
  });
  check("relative and protocol-relative links resolve", () => {
    assert.strictEqual(c.relative, "https://www.glassdoor.com/Job/a-b.htm");
    assert.strictEqual(c.protocol_relative, "https://www.glassdoor.com/Job/a.htm");
  });
  check("trailing slash is normalised away", () => {
    assert.strictEqual(c.trailing_slash, "https://www.glassdoor.com/Job/a.htm");
  });
  check("partner redirect links are rejected, not collapsed", () => {
    assert.strictEqual(c.partner_redirect, null);
  });
  check("non-http and empty links are rejected", () => {
    assert.strictEqual(c.javascript, null);
    assert.strictEqual(c.empty, null);
  });

  const m = data.location_matches ?? {};
  check("Gurgaon accepts a Gurugram card", () => {
    assert.strictEqual(m["gurgaon<-gurugram"], true);
    assert.strictEqual(m["gurugram<-gurgaon"], true);
    assert.strictEqual(m["case_insensitive"], true);
  });
  check("Bangalore accepts a Bengaluru card", () => {
    assert.strictEqual(m["bangalore<-bengaluru"], true);
  });
  check("a clearly different city is rejected", () => {
    assert.strictEqual(m["gurugram<-tempe"], false);
    assert.strictEqual(m["gurugram<-monterey"], false);
    assert.strictEqual(m["bengaluru<-pune"], false);
    assert.strictEqual(m["india<-tempe"], false);
  });
  check("a card with no location is rejected rather than fabricated", () => {
    assert.strictEqual(m["gurugram<-empty"], false);
    assert.strictEqual(m["gurugram<-none"], false);
  });
  check("a remote card is kept for a city search", () => {
    assert.strictEqual(m["gurugram<-remote"], true);
    assert.strictEqual(m["india<-remote"], true);
  });
  check("matching is whole-word, not a substring", () => {
    assert.strictEqual(m["gurugram<-burgundy"], false);
  });
  check("Delhi NCR covers Gurugram", () => {
    assert.strictEqual(m["delhi_ncr<-gurugram"], true);
  });
  check("a matching city is accepted", () => {
    assert.strictEqual(m.hyderabad, true);
    assert.strictEqual(m.mumbai, true);
  });

  const a = data.location_aliases ?? {};
  check("aliases expand to both spellings", () => {
    assert.deepStrictEqual(a.gurgaon, ["gurgaon", "gurugram"]);
    assert.deepStrictEqual(a.bangalore, ["bangalore", "bengaluru"]);
  });

  const d = data.posted_dates ?? {};
  check("relative ages parse to concrete dates", () => {
    assert.match(String(d.one_day_ago), /^\d{4}-\d{2}-\d{2}$/);
    assert.match(String(d.just_posted), /^\d{4}-\d{2}-\d{2}$/);
    assert.match(String(d.hours), /^\d{4}-\d{2}-\d{2}$/);
    assert.match(String(d.yesterday), /^\d{4}-\d{2}-\d{2}$/);
    assert.strictEqual(d.unparseable, null);
  });
  check("an unparseable age is reported as missing, not guessed", () => {
    assert.strictEqual(d.unparseable, null);
  });

  const f = data.freshness ?? {};
  check("the 30-day freshness rule is enforced", () => {
    assert.strictEqual(f.today_within, true);
    assert.strictEqual(f.old_outside, true);
  });

  const b = data.budget ?? {};
  check("request budget stays small and bounded", () => {
    assert.ok(b.max_attempts >= 1 && b.max_attempts <= 5, `attempts=${b.max_attempts}`);
    assert.ok(b.max_load_more >= 0 && b.max_load_more <= 5, `load_more=${b.max_load_more}`);
  });

  const id = data.identity ?? {};
  check("identity hierarchy: posting id beats URL beats text", () => {
    assert.strictEqual(id.id_wins_over_url, true);
    assert.strictEqual(id.url_dedupes_tracking_variants, true);
    assert.strictEqual(id.text_fallback_stable, true);
    assert.strictEqual(id.text_key_differs_from_url_key, true);
  });

  const dd = data.dedup ?? {};
  check("load-more folding: A,B,C then A,B,C,D,E yields only D,E", () => {
    assert.deepStrictEqual(dd.fresh_batch_1, ["A", "B", "C"]);
    assert.deepStrictEqual(dd.fresh_batch_2, ["D", "E"]);
    assert.strictEqual(dd.unique_total, 5);
    assert.strictEqual(dd.raw_total, 8);
    assert.strictEqual(dd.duplicates, 3);
  });

  const fa = data.location_aliases ?? {};
  check("faridabad alias list has no duplicated no-op entry", () => {
    assert.deepStrictEqual(fa.faridabad, ["faridabad"]);
  });

  // ─── Control flow: scripted pages driving the real scrape ───────────────────
  // Each scenario ran scrape_glassdoor_playwright against a fake Playwright
  // page, so the state machine, load-more loop and metrics below were executed,
  // not grepped from the source.
  const s = data.scenarios ?? {};

  check("a rendered results page with postings succeeds", () => {
    const r = s.results_control ?? {};
    assert.strictEqual(r.error, null);
    assert.strictEqual(r.page_state, "results");
    assert.strictEqual(r.job_count, 3);
  });

  check("a real search page with zero postings stays EMPTY, not FAILED", () => {
    const r = s.empty_control ?? {};
    assert.strictEqual(r.error, null);
    assert.strictEqual(r.page_state, "empty");
    assert.strictEqual(r.job_count, 0);
  });

  check("REGRESSION: challenge page after open -> FAILED, never EMPTY", () => {
    const r = s.hard_block_after_open ?? {};
    assert.strictEqual(r.page_state, "challenge", "document must be classified as challenge");
    assert.strictEqual(
      typeof r.error === "string" && r.error.length > 0,
      true,
      `challenge must fail the site, got error=${JSON.stringify(r.error)}`,
    );
    assert.strictEqual(r.job_count, 0);
  });

  check("REGRESSION: interstitial that never clears -> FAILED", () => {
    const r = s.challenge_never_clears ?? {};
    assert.strictEqual(r.page_state, "challenge");
    assert.strictEqual(
      typeof r.error === "string" && r.error.length > 0,
      true,
      `blocked board must fail, got error=${JSON.stringify(r.error)}`,
    );
    assert.strictEqual(r.job_count, 0);
  });

  check("REGRESSION: load-more counts only genuinely new cards", () => {
    const r = s.load_more_dedup ?? {};
    assert.strictEqual(r.error, null);
    assert.strictEqual(r.page_state, "results");
    // The extractor re-read the whole document: A,B,C,D,E = 8 raw extractions
    // across two batches, but only 5 distinct postings exist.
    const cards = r.stats ?? {};
    assert.strictEqual(cards.raw_cards, 8, "raw must include re-extracted cards");
    assert.strictEqual(cards.unique_cards, 5, "unique must fold re-extractions");
    assert.strictEqual(cards.duplicates, 3, "raw == unique + duplicates");
    assert.strictEqual(cards.examined, 5);
    assert.strictEqual(cards.valid, 5);
    assert.strictEqual(cards.load_more_fetches, 1);
    assert.deepStrictEqual(r.titles, ["A Engineer", "B Engineer", "C Engineer", "D Engineer", "E Engineer"]);
    const logLine = (r.logs ?? []).find((l: string) => l.includes("load-more #1:"));
    assert.ok(logLine, "load-more log line must be present");
    assert.match(logLine, /load-more #1: 2 new cards/, "'new cards' must mean genuinely new");
  });
}

console.log(
  `\n${skipped ? "SKIPPED (no venv)" : failures === 0 ? "ALL PASS" : "FAILED"}: ` +
    `${checks - failures}/${checks} checks passed` +
    (skipped ? " (driver-dependent checks did not run)" : ""),
);
if (!skipped && failures > 0) process.exit(1);
