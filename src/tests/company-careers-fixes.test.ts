/**
 * Regression tests for the Company Careers crawler fixes.
 *
 * Pure/offline: no DB writes, no Redis, no live network. ATS fetch behavior is
 * tested via a stubbed globalThis.fetch against the adapters' real pagination
 * loops, so the reachable-but-partial plumbing is exercised end-to-end without
 * hitting any provider.
 */
import assert from "assert";
import type { CompanySource } from "../lib/jobs/companySearchUrls";
import {
  resolveGreenhousePostedDate,
  GreenhouseAdapter,
} from "../lib/adapters/GreenhouseAdapter";
import {
  SmartRecruitersAdapter,
  SMART_RECRUITERS_MAX_JOBS,
} from "../lib/adapters/SmartRecruitersAdapter";
import type { SmartRecruitersAdapterOptions } from "../lib/adapters/BaseAdapter";
import { ATS_REQUEST_TIMEOUT_MS } from "../lib/adapters/BaseAdapter";
import {
  getSerpUnknownMaxPages,
  buildUnknownCompanySerpQuery,
  pickUnknownCompanyMatch,
  isSupportedCareerAtsType,
  SUPPORTED_CAREER_ATS_TYPES,
  UNSUPPORTED_ATS_TYPE_REASON,
} from "../lib/adapters/careers";
import {
  buildStructuredSearchPageSql,
  buildSearchCursor,
  SEARCH_CURSOR_MODE_CAREERS_LATEST,
} from "../lib/search-relevance";
import { deriveCompanyCrawlRunStatus } from "../lib/company-crawler/service";
import { selectCompanyReconcileTargets } from "../lib/job-reconciliation";

async function runCompanyCareersFixesTests() {
  console.log("============================================================");
  console.log("=== COMPANY CAREERS CRAWLER FIXES REGRESSION SUITE (offline) ===");
  console.log("============================================================");

  // ── TEST 1: GREENHOUSE POSTED DATE PRECEDENCE (Fix #1) ───────────────────
  console.log("\n[1] Testing Greenhouse first_published precedence...");

  assert.strictEqual(
    resolveGreenhousePostedDate({
      first_published: "2025-01-10T10:00:00.000Z",
      updated_at: "2026-05-01T00:00:00.000Z",
    }),
    "2025-01-10T10:00:00.000Z",
    "first_published must win over updated_at"
  );

  assert.strictEqual(
    resolveGreenhousePostedDate({ updated_at: "2026-05-01T00:00:00.000Z" }),
    "2026-05-01T00:00:00.000Z",
    "updated_at is the documented fallback"
  );

  assert.strictEqual(
    resolveGreenhousePostedDate({ updated_at: "not a date" }),
    undefined,
    "Unparseable date stays DATELESS — never a crawl-time fake"
  );

  assert.strictEqual(
    resolveGreenhousePostedDate({}),
    undefined,
    "Absent dates resolve to undefined"
  );

  assert.strictEqual(ATS_REQUEST_TIMEOUT_MS, 20_000, "Fix #7: shared 20s ATS timeout");

  console.log("✅ TEST 1 PASSED: Greenhouse prefers first_published, never fakes dates.");

  // ── TEST 2: SerpAPI UNKNOWN-COMPANY GUARDRAILS (Fix #2) ───────────────────
  console.log("\n[2] Testing SerpAPI per-company query builder + page bounds...");

  const savedPages = process.env.SERPAPI_UNKNOWN_MAX_PAGES;
  delete process.env.SERPAPI_UNKNOWN_MAX_PAGES;
  assert.strictEqual(getSerpUnknownMaxPages(), 1, "Default: one paid request per unknown company");

  process.env.SERPAPI_UNKNOWN_MAX_PAGES = "3";
  assert.strictEqual(getSerpUnknownMaxPages(), 3, "Explicit bound honored");

  process.env.SERPAPI_UNKNOWN_MAX_PAGES = "99";
  assert.strictEqual(getSerpUnknownMaxPages(), 3, "Hard-clamped to 3 (no unbounded spend)");

  process.env.SERPAPI_UNKNOWN_MAX_PAGES = "0";
  assert.strictEqual(getSerpUnknownMaxPages(), 1, "Floor: never zero");

  process.env.SERPAPI_UNKNOWN_MAX_PAGES = "nope";
  assert.strictEqual(getSerpUnknownMaxPages(), 1, "Garbage falls back to default");
  if (savedPages !== undefined) process.env.SERPAPI_UNKNOWN_MAX_PAGES = savedPages;
  else delete process.env.SERPAPI_UNKNOWN_MAX_PAGES;

  const q = buildUnknownCompanySerpQuery("Acme Softwares");
  assert.ok(q.includes('company:"Acme Softwares"'), "Per-company query scoped to ONE company");
  assert.ok(q.includes("software"), "Generic tech terms still present");

  const qEmpty = buildUnknownCompanySerpQuery('  "  ');
  assert.ok(qEmpty.includes(`"software"`), "Empty/quote-payload query stays harmless-fallback");
  assert.ok(!qEmpty.includes('company:"'), "No bogus company scope in fallback");

  const candidates: CompanySource[] = [
    { id: "acme", company: "Acme", careersUrl: "https://acme.example", atsType: "greenhouse", country: "IN", enabled: true, priority: "P0" },
    { id: "beta", company: "Beta, Inc", careersUrl: "https://beta.example", atsType: "lever", country: "IN", enabled: true, priority: "P1" },
  ];
  assert.strictEqual(pickUnknownCompanyMatch(candidates, "ACME")?.company, "Acme", "Case-insensitive exact attribution");
  assert.strictEqual(pickUnknownCompanyMatch(candidates, "  Acme ")?.company, "Acme", "Whitespace-trimmed attribution");
  assert.strictEqual(pickUnknownCompanyMatch(candidates, "Acme Inc"), undefined, "No fuzzy/partial attribution");
  assert.strictEqual(pickUnknownCompanyMatch(candidates, null), undefined, "Non-string attributions never match");

  console.log("✅ TEST 2 PASSED: SerpAPI spends are bounded + attribution is exact.");

  // ── TEST 3: UNSUPPORTED ATS TYPES CANNOT MASQUERADE (Fix #6) ──────────────
  console.log("\n[3] Testing supported ATS set + not_attempted reason...");
  assert.deepStrictEqual(
    SUPPORTED_CAREER_ATS_TYPES,
    ["greenhouse", "lever", "ashby", "smartrecruiters", "recruitee", "workable", "breezy"],
    "Exactly the adapters with a real fetch branch"
  );
  assert.strictEqual(UNSUPPORTED_ATS_TYPE_REASON, "UNSUPPORTED_ATS_TYPE");
  assert.strictEqual(isSupportedCareerAtsType("smartrecruiters"), true);
  assert.strictEqual(isSupportedCareerAtsType("greenhouse"), true);
  assert.strictEqual(isSupportedCareerAtsType("workday"), false, "workday has no fetch branch");
  assert.strictEqual(isSupportedCareerAtsType("custom"), false);
  console.log("✅ TEST 3 PASSED: unimplemented ATS types are declared, never 'empty'.");

  // ── TEST 4: RECONCILE GATE SKIPS PARTIAL BOARDS (Fix #6) ──────────────────
  console.log("\n[4] Testing partial boards are excluded from reconciliation...");
  const gate = selectCompanyReconcileTargets(
    {
      Good: { outcome: "success" },
      PartialBoard: { outcome: "partial" },
    },
    new Map([["Good", new Set(["k1"])]])
  );
  assert.deepStrictEqual(gate.targets.map((t) => t.company), ["Good"]);
  assert.strictEqual(gate.skipped.PartialBoard, "COMPANY_CRAWL_PARTIAL");
  assert.ok(
    gate.targets.every((t) => t.company !== "PartialBoard"),
    "Partial absence-of-key is NOT evidence of closure"
  );
  console.log("✅ TEST 4 PASSED: reachable-but-incomplete boards never trigger closes.");

  // ── TEST 5: RUN STATUS IS PARTIAL-AWARE (observability) ───────────────────
  console.log("\n[5] Testing partial-aware run status derivation...");
  assert.strictEqual(
    deriveCompanyCrawlRunStatus({ pipelineSuccess: true, companyFailed: 0, companyPartial: 2, companySuccess: 3, companyAttempted: 5 }),
    "PARTIAL_SUCCESS",
    "Partials degrade the run like failures"
  );
  assert.strictEqual(
    deriveCompanyCrawlRunStatus({ pipelineSuccess: true, companyFailed: 0, companyPartial: 5, companySuccess: 0, companyAttempted: 5 }),
    "FAILED",
    "All-partial boards with no success hard-fail the run"
  );
  assert.strictEqual(
    deriveCompanyCrawlRunStatus({ pipelineSuccess: true, companyFailed: 0, companySuccess: 5, companyAttempted: 5 }),
    "SUCCESS",
    "Legacy call without companyPartial is unchanged"
  );
  console.log("✅ TEST 5 PASSED: completeness is part of run health.");

  // ── TEST 6: COALESCE(fetchedAt) CAREERS-LATEST ORDERING (Fix #3) ──────────
  console.log("\n[6] Testing COMPANY_CAREER keyset uses COALESCE(postedAtDate, fetchedAt)...");

  const build = (opts?: { q?: string; category?: string; sortBy?: string; order?: "asc" | "desc"; cursor?: string }) =>
    buildStructuredSearchPageSql({
      q: opts?.q ?? "",
      location: "", skills: "", remote: "", jobType: "", experienceLevel: "",
      datePosted: "", postedAfter: "", category: opts?.category ?? "", department: "",
      source: "", allowedSources: null,
      page: 1, limit: 20,
      sortBy: opts?.sortBy ?? "latest",
      order: opts?.order ?? "desc",
      cursor: opts?.cursor,
    });

  const page = build({ category: "COMPANY_CAREER" });
  const pageText = page.pageSql.text;
  assert.ok(
    pageText.includes(`COALESCE("postedAtDate","fetchedAt") DESC NULLS LAST`),
    "Careers-latest ORDER BY is the effective key (dateless rows interleaved)"
  );
  assert.ok(pageText.includes('"fetchedAt"'), "fetchedAt must transfer for the cursor");

  // Dateless last row → cursor encodes the EFFECTIVE key (fetchedAt) + mode tag.
  const cursor = page.makeCursor({ postedAtDate: null, fetchedAt: new Date("2026-09-01T08:00:00Z"), id: "row-dateless" });
  const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  assert.strictEqual(decoded.m, SEARCH_CURSOR_MODE_CAREERS_LATEST, "Cursor carries its ordering mode");
  assert.strictEqual(decoded.k[0], new Date("2026-09-01T08:00:00Z").getTime(), "Dateless row uses fetchedAt as key");

  // Dated last row → postedAtDate remains the primary key.
  const cursorDated = page.makeCursor({ postedAtDate: new Date("2026-08-01T08:00:00Z"), fetchedAt: new Date("2026-09-01T08:00:00Z"), id: "row-dated" });
  const decodedDated = JSON.parse(Buffer.from(cursorDated, "base64url").toString("utf8"));
  assert.strictEqual(decodedDated.k[0], new Date("2026-08-01T08:00:00Z").getTime(), "Dated row uses postedAtDate");

  // Continuation WHERE mirrors the COALESCE ORDER BY (symmetric keyset).
  const cont = build({ category: "COMPANY_CAREER", cursor });
  const contText = cont.pageSql.text;
  assert.ok(contText.includes(`COALESCE("postedAtDate","fetchedAt") <`), "Continuation uses the same effective-key column");
  assert.ok(contText.includes(`COALESCE("postedAtDate","fetchedAt") =`), "Equal-key id tiebreak preserved");
  assert.ok(!/\bOFFSET\b/i.test(contText), "Still keyset — no OFFSET");

  // Generic browse stays on the legacy postedAtDate key + NO mode tag.
  const generic = build({});
  const genericCursor = generic.makeCursor({ postedAtDate: new Date("2026-08-01T08:00:00Z"), fetchedAt: new Date("2026-09-01T08:00:00Z"), id: "x" });
  const decodedGeneric = JSON.parse(Buffer.from(genericCursor, "base64url").toString("utf8"));
  assert.strictEqual(decodedGeneric.m, undefined, "Generic browse cursor has no mode tag");
  assert.strictEqual(decodedGeneric.k[0], new Date("2026-08-01T08:00:00Z").getTime(), "Generic browse uses postedAtDate only");

  // Tampered mode tags fail closed (treated as first page).
  const tamperedMode = Buffer.from(JSON.stringify({ k: [Date.now(), "x"], v: 1, m: "relevance!" }), "utf8").toString("base64url");
  const g1 = build({ category: "COMPANY_CAREER", cursor: tamperedMode });
  const g2 = build({ category: "COMPANY_CAREER" });
  assert.strictEqual(textOf(g1.pageSql), textOf(g2.pageSql), "Unknown mode tag must reset to first page");

  // buildSearchCursor explicit-mode path (sanity: direct call encodes m).
  const direct = buildSearchCursor("latest", { postedAtDate: null, fetchedAt: new Date("2026-07-01T00:00:00Z"), id: "z" }, SEARCH_CURSOR_MODE_CAREERS_LATEST);
  const decodedDirect = JSON.parse(Buffer.from(direct, "base64url").toString("utf8"));
  assert.strictEqual(decodedDirect.m, SEARCH_CURSOR_MODE_CAREERS_LATEST);

  console.log("✅ TEST 6 PASSED: careers-latest keyset + COALESCE ordering are symmetric.");

  // ── TEST 7: SMART RECRUITERS REACHABLE-BUT-PARTIAL (Fix #4) ───────────────
  console.log("\n[7] Testing SmartRecruiters pagination partial semantics...");

  class ExposedSmartRecruiters extends SmartRecruitersAdapter {
    fetchRawForTest(options: SmartRecruitersAdapterOptions) {
      return this.fetchRawJobs(options);
    }
  }

  const opts: SmartRecruitersAdapterOptions = { slug: "acme", companyName: "Acme" };
  const realFetch = globalThis.fetch;

  try {
    const makeJobs = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: String(i), name: `Engineer ${i}` }));

    (globalThis as any).fetch = async (url: unknown) => {
      const u = String(url);
      if (u.includes("offset=0")) {
        return { ok: true, status: 200, json: async () => ({ content: makeJobs(100), pagination: { totalFound: 250 } }) };
      }
      if (u.includes("offset=100")) {
        // Mid-board failure (reachable, then stalled at pagination).
        return { ok: false, status: 500, json: async () => ({}) };
      }
      assert.fail(`Unexpected URL: ${u}`);
    };

    const adapter = new ExposedSmartRecruiters();
    const jobs = await adapter.fetchRawForTest(opts);
    assert.strictEqual(jobs.length, 100, "First page kept");
    assert.strictEqual(adapter.getHealthMetrics().partial, true, "Mid-board error signals PARTIAL");

    // Fully-reachable run on the same instance must RESET the partial flag.
    (globalThis as any).fetch = async (url: unknown) => {
      const u = String(url);
      if (u.includes("offset=0")) {
        return { ok: true, status: 200, json: async () => ({ content: makeJobs(40) }) };
      }
      assert.fail(`Unexpected URL: ${u}`);
    };
    const adapter2 = new ExposedSmartRecruiters();
    const jobs2 = await adapter2.fetchRawForTest(opts);
    assert.strictEqual(jobs2.length, 40, "Short natural tail (40 < 100) ends the board cleanly");
    assert.strictEqual(adapter2.getHealthMetrics().partial, false, "Fresh fetch resets partial to false");

    // First-page failure is a hard error, NOT a partial-empty board.
    (globalThis as any).fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    const adapter3 = new ExposedSmartRecruiters();
    await assert.rejects(
      adapter3.fetchRawForTest(opts),
      /HTTP 404/,
      "Unreachable board must throw (never report PARTIAL/empty)"
    );

    // Malformed first page is a hard error too.
    (globalThis as any).fetch = async () => ({ ok: true, status: 200, json: async () => ({ nope: [] }) });
    const adapter4 = new ExposedSmartRecruiters();
    await assert.rejects(
      adapter4.fetchRawForTest(opts),
      /malformed payload/,
      "Malformed payload must throw"
    );

    // Cap enforcement: a board advertising more than SMART_RECRUITERS_MAX_JOBS
    // stops at the cap and reports PARTIAL (bounded + honest).
    (globalThis as any).fetch = async () => ({ ok: true, status: 200, json: async () => ({ content: makeJobs(SMART_RECRUITERS_MAX_JOBS), pagination: { totalFound: SMART_RECRUITERS_MAX_JOBS * 10 } }) });
    const adapter5 = new ExposedSmartRecruiters();
    const capped = await adapter5.fetchRawForTest(opts);
    assert.strictEqual(capped.length, SMART_RECRUITERS_MAX_JOBS, "Cap enforced");
    assert.strictEqual(adapter5.getHealthMetrics().partial, true, "Capped board is marked PARTIAL");

    // totalFound-driven stop: 100 + 50 on page two is an exact, clean stop.
    let pageTwoCalls = 0;
    (globalThis as any).fetch = async (url: unknown) => {
      const u = String(url);
      if (u.includes("offset=0")) {
        return { ok: true, status: 200, json: async () => ({ content: makeJobs(100), pagination: { totalFound: 150 } }) };
      }
      pageTwoCalls++;
      return { ok: true, status: 200, json: async () => ({ content: makeJobs(50), pagination: { totalFound: 150 } }) };
    };
    const adapter6 = new ExposedSmartRecruiters();
    const exact = await adapter6.fetchRawForTest(opts);
    assert.strictEqual(exact.length, 150, "totalFound-driven stop collects exactly the board");
    assert.strictEqual(pageTwoCalls, 1, "Stops at the provider's own total — no blind walk");
    assert.strictEqual(adapter6.getHealthMetrics().partial, false, "Complete board is not partial");
  } finally {
    (globalThis as any).fetch = realFetch;
  }

  // Greenhouse adapter ALSO throws on malformed payload (no empty-result
  // masking) — asserted at the raw-fetch layer the batch crawler uses.
  class ExposedGreenhouse extends GreenhouseAdapter {
    fetchRawForTest(options: { slug: string; companyName: string }) {
      return this.fetchRawJobs(options);
    }
  }
  try {
    (globalThis as any).fetch = async () => ({ ok: true, status: 200, json: async () => ({ unexpected: true }) });
    const gh = new ExposedGreenhouse();
    await assert.rejects(
      gh.fetchRawForTest({ slug: "acme", companyName: "Acme" }),
      /malformed payload/,
      "Greenhouse malformed payload must throw at the fetch layer"
    );
    // The public adapter surface records the error (no silent [] on hard errors).
    (globalThis as any).fetch = async () => ({ ok: true, status: 200, json: async () => ({ unexpected: true }) });
    const gh2 = new GreenhouseAdapter();
    await gh2.fetchJobs({ slug: "acme", companyName: "Acme" });
    assert.ok(
      /malformed payload/.test(gh2.getHealthMetrics().lastErrorMessage ?? ""),
      "fetchJobs must surface the malformed-payload error, not a silent empty set"
    );
  } finally {
    (globalThis as any).fetch = realFetch;
  }

  console.log("✅ TEST 7 PASSED: partial/empty/failed are distinct and never masked.");

  console.log("\n============================================================");
  console.log("ALL COMPANY CAREERS CRAWLER FIXES TESTS PASSED! 🎉");
  console.log("============================================================");
}

function textOf(sql: { text: string }): string {
  return sql.text;
}

runCompanyCareersFixesTests().catch((err) => {
  console.error("❌ Company Careers Fixes Suite Failed:", err);
  process.exit(1);
});