import assert from "assert";
import {
  buildCanonicalFingerprint,
  buildSourceJobKey,
  buildCanonicalUrlKey,
  buildJobIdentity,
  buildContentHash,
  normalizeCompany,
  normalizeIdentityText,
} from "../lib/job-identity";
import { canonicalizeUrl } from "../lib/url-cleaner";
import { parsePostedDateStrict } from "../lib/parse-posted-date";

/**
 * Pure unit tests (no database, no external APIs) for the job-identity,
 * URL-canonicalization and posted-date layers that drive the crawler's
 * incremental, deduplicated behavior.
 *
 *   npx tsx src/tests/job-identity.test.ts
 */

function expectSame(actual: string | Date | null, expected: string | Date | null, label: string) {
  assert.strictEqual(actual, expected, label);
}

function expectDiff(a: string | Date | null, b: string | Date | null, label: string) {
  assert.notStrictEqual(a, b, label);
}

console.log("=== JOB IDENTITY UNIT TESTS ===\n");

// ── TEST 1: Fingerprint is stable across crawls (different days) ──────────
{
  const day1 = buildCanonicalFingerprint({ company: "Swiggy", title: "Sales Manager", location: "Bengaluru, Karnataka, India", employmentType: "full-time" });
  const day2 = buildCanonicalFingerprint({ company: "  swiggy ", title: "sales manager", location: "Bengaluru, Karnataka, India", employmentType: "Full Time" });
  expectSame(day1, day2, "Same job crawled on different days → same fingerprint (TEST 3)");
}

// ── TEST 2: Genuinely different jobs → different fingerprints ─────────────
{
  const a = buildCanonicalFingerprint({ company: "Accenture", title: "Custom Software Engineer", location: "Jaipur, Rajasthan, India", employmentType: "full-time" });
  const b = buildCanonicalFingerprint({ company: "Accenture", title: "Custom Software Engineer", location: "Pune, Maharashtra, India", employmentType: "full-time" });
  expectDiff(a, b, "Different city → different fingerprint (no over-merge)");
}

// ── TEST 3: URL canonicalization collapses tracking parameters ────────────
{
  const u1 = canonicalizeUrl("https://in.linkedin.com/jobs/view/react-js-full-stack-developer-at-infosys-4440250960?position=10&pageNum=0&refId=UgtH6erwCIJsw0TjiOLVxA%3D%3D");
  const u2 = canonicalizeUrl("https://in.linkedin.com/jobs/view/react-js-full-stack-developer-at-infosys-4440250960?position=9&refId=xyz&trackingId=abc");
  expectSame(u1, u2, "LinkedIn tracking params (position/refId/trackingId) collapse to one canonical URL (TEST 2)");
  assert.ok(u1!.includes("4440250960"), "canonical URL keeps the job id");

  const withUtm = canonicalizeUrl("https://example.com/job/123?utm_source=x&ref=abc");
  const noUtm = canonicalizeUrl("https://example.com/job/123");
  expectSame(withUtm, noUtm, "UTM/ref params removed");
}

// ── TEST 4: canonicalUrlKey derives from canonical URL ─────────────────────
{
  const k1 = buildCanonicalUrlKey("https://example.com/job/123?utm_source=x");
  const k2 = buildCanonicalUrlKey("https://example.com/job/123?ref=abc");
  expectSame(k1, k2, "canonicalUrlKey same for tracking variants");
  expectDiff(k1, buildCanonicalUrlKey("https://example.com/job/456"), "canonicalUrlKey differs for different jobs");
}

// ── TEST 5: sourceJobKey — stable, source-scoped ──────────────────────────
{
  const k1 = buildSourceJobKey("linkedin", "4440250960");
  const k2 = buildSourceJobKey("linkedin", " 4440250960 ");
  expectSame(k1, k2, "sourceJobKey ignores whitespace/case");
  expectDiff(k1, buildSourceJobKey("linkedin", "4440250961"), "different sourceId → different key");
  expectDiff(k1, buildSourceJobKey("indeed", "4440250960"), "different source → different key");
  expectSame(buildSourceJobKey("linkedin", ""), null, "no sourceId → no sourceJobKey");
}

// ── TEST 6: Full identity resolution (LEVEL 1/2/3) ─────────────────────────
{
  const id1 = buildJobIdentity({
    source: "linkedin",
    sourceJobId: "4440250960",
    sourceUrl: "https://in.linkedin.com/jobs/view/foo-4440250960?position=3&refId=a",
    applyUrl: "https://in.linkedin.com/jobs/view/foo-4440250960?position=3&refId=a",
    company: "Infosys",
    title: "React js Full stack developer",
    location: "Bengaluru East, Karnataka, India",
    employmentType: "full-time",
  });
  const id2 = buildJobIdentity({
    source: "linkedin",
    sourceJobId: "4440250960",
    sourceUrl: "https://in.linkedin.com/jobs/view/foo-4440250960?position=9&refId=z",
    applyUrl: "https://in.linkedin.com/jobs/view/foo-4440250960?position=9&refId=z",
    company: "Infosys",
    title: "React js Full stack developer",
    location: "Bengaluru East, Karnataka, India",
    employmentType: "full-time",
  });
  expectSame(id1.sourceJobKey, id2.sourceJobKey, "LEVEL-1 identity stable");
  expectSame(id1.canonicalUrlKey, id2.canonicalUrlKey, "LEVEL-2 identity stable across tracking variants");
  expectSame(id1.fingerprint, id2.fingerprint, "LEVEL-3 identity stable");
}

// ── TEST 7: Content hash change detection ──────────────────────────────────
{
  const base = { title: "SWE", company: "X", location: "Remote", description: "Do things", applyUrl: "https://x/job/1", postedAtDate: new Date("2026-08-01"), salary: "10L" };
  const h1 = buildContentHash(base);
  const h2 = buildContentHash({ ...base });
  expectSame(h1, h2, "unchanged job → same content hash (skip)");
  const h3 = buildContentHash({ ...base, description: "Do things now with more detail" });
  expectDiff(h1, h3, "changed description → different content hash (update)");
  const h4 = buildContentHash({ ...base, postedAtDate: new Date("2026-08-02") });
  expectDiff(h1, h4, "changed posting date → different content hash");
}

// ── TEST 8: Posted-date parsing — never crawl time for unknown dates ───────
{
  const threeDays = parsePostedDateStrict("3 days ago");
  assert.ok(threeDays, "numeric relative text parses");
  assert.ok(Math.abs(Date.now() - 3 * 86400000 - threeDays!.getTime()) < 3600000, "3 days ago ≈ 3 days (TEST 9)");

  const iso = parsePostedDateStrict("2026-08-01T10:00:00.000Z");
  assert.ok(iso && iso.toISOString().startsWith("2026-08-01"), "explicit ISO date used directly");

  expectSame(parsePostedDateStrict(""), null, "empty date → null");
  expectSame(parsePostedDateStrict("Recently listed"), null, "vague 'Recently listed' → null (do not invent date)");
  expectSame(parsePostedDateStrict("unknown garbage"), null, "unparseable → null");
  expectSame(parsePostedDateStrict(null), null, "missing → null");
}

// ── TEST 9: Company normalization ──────────────────────────────────────────
{
  expectSame(normalizeCompany("Accenture in India"), normalizeCompany("Accenture"), "country suffix stripped");
  expectSame(normalizeCompany("Infosys Technologies Pvt. Ltd."), normalizeCompany("infosys"), "legal suffixes stripped");
}

// ── TEST 10: Identity must not depend on crawl time / UUIDs ────────────────
{
  const a = buildJobIdentity({ source: "linkedin", sourceJobId: "123", company: "A", title: "T", location: "L", employmentType: "full-time" });
  // Simulate another day: same inputs → same keys (no timestamps involved)
  const b = buildJobIdentity({ source: "linkedin", sourceJobId: "123", company: "A", title: "T", location: "L", employmentType: "full-time" });
  expectSame(a.sourceJobKey, b.sourceJobKey, "identity does not depend on crawl time");
  expectSame(a.canonicalUrlKey, b.canonicalUrlKey, "url identity does not depend on crawl time");
  expectSame(a.fingerprint, b.fingerprint, "fingerprint does not depend on crawl time");
}

// ── Sanity: normalization helper ───────────────────────────────────────────
{
  expectSame(normalizeIdentityText("  Senior  Software — Engineer! "), "senior software engineer", "text normalization collapses case/punct");
}

console.log("\n✅ ALL JOB IDENTITY UNIT TESTS PASSED");
