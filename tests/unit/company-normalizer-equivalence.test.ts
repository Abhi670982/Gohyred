import assert from "assert";
import {
  normalizeCompanyName,
  companiesMatch,
} from "@/lib/startup-radar/company-normalizer";

console.log("------------------------------------------------------------");
console.log("Unit Tests: Company Normalizer equivalence + cache safety");
console.log("------------------------------------------------------------");

// ─────────────────────────────────────────────────────────────────────
// The ORIGINAL implementation, copied verbatim from before the
// precompiled-pattern / memoization change. The optimised version MUST
// agree with this on every input: the change is a performance change only.
const COMPANY_SUFFIXES = [
  "private limited", "pvt ltd", "pvt. ltd", "pvt ltd.", "pvt. ltd.",
  "pvt limited", "pvt. limited",
  "limited", "ltd", "ltd.", "ltd",
  "inc", "inc.", "incorporated",
  "llc", "l.l.c.",
  "corp", "corp.", "corporation",
  "co", "co.", "company",
  "gmbh", "ag", "sa", "s.a.",
  "plc", "pte ltd", "pte. ltd",
  "pty ltd", "pty. ltd",
  "llp", "l.l.p.",
  "technologies", "tech", "software", "solutions", "services", "labs", "india", "digital",
];
const NOISE_WORDS = new Set(["the", "a", "an"]);

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function originalNormalize(raw: string | null | undefined): string {
  if (!raw) return "";
  let name = raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!name) return "";

  for (let pass = 0; pass < 3; pass++) {
    let stripped = false;
    for (const suffix of COMPANY_SUFFIXES) {
      const suffixPattern = new RegExp(`\\b${escapeRegex(suffix)}\\s*$`, "i");
      const before = name;
      const candidate = name.replace(suffixPattern, "").trim();
      if (candidate.length > 0 && candidate !== before) {
        name = candidate;
        stripped = true;
        break;
      }
    }
    if (!stripped) break;
  }

  const words = name.split(" ").filter((w) => !NOISE_WORDS.has(w));
  return words.join(" ").trim();
}

const CORPUS: Array<string | null | undefined> = [
  // documented equivalences
  "ABC Technologies Pvt. Ltd.",
  "ABC Technologies Private Limited",
  "abc technologies",
  // every suffix family
  "Acme Limited", "Acme Ltd.", "Acme Ltd", "Acme Limited Limited",
  "Foo Inc", "Foo Inc.", "Foo Incorporated",
  "Bar LLC", "Bar L.L.C.",
  "Baz Corp", "Baz Corp.", "Baz Corporation",
  "Qux Co", "Qux Co.", "Qux Company",
  "Zed GmbH", "Zed AG", "Zed SA", "Zed S.A.",
  "Pte Ltd", "Pte. Ltd", "Pty Ltd", "Pty. Ltd",
  "Solo LLP", "Solo L.L.P.",
  "Deep Tech", "Deep Technologies", "Deep Software", "Deep Solutions",
  "Deep Services", "Deep Labs", "Deep India", "Deep Digital",
  // compound suffixes (multi-pass stripping)
  "Acme Technologies Pvt Ltd",
  "Acme Software Private Limited",
  "Acme Labs India Pvt Ltd",
  "Nested Technologies Solutions Software",
  // noise words
  "The Acme Company", "A Acme", "An Acme",
  // punctuation / whitespace / casing chaos
  "  ACME,   Corp.  ", "a.c.m.e.---corp", "Acme (India) Pvt. Ltd.",
  "Acme\t\nLtd", "  ", "", "---", "!!!",
  // unicode
  "Café Technologies", "日本 Tech", "Ñoño Solutions",
  // multi-space collapse
  "Acme     Corp", "  Acme Corp  ",
  // nullish
  null, undefined,
];

async function runTests() {
  console.log("Test 1: optimised normalizer is byte-identical to the original algorithm");
  for (const input of CORPUS) {
    const got = normalizeCompanyName(input);
    const want = originalNormalize(input);
    assert.strictEqual(
      got,
      want,
      `mismatch for ${JSON.stringify(input)}: got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`
    );
  }
  console.log(`  ✅ ${CORPUS.length} inputs produce identical output`);

  console.log("Test 2: repeated calls (cache hits) still agree with the original");
  // Run the whole corpus three times: the first pass populates the cache,
  // the rest are hits. Every pass must still match the original.
  for (let round = 0; round < 3; round++) {
    for (const input of CORPUS) {
      assert.strictEqual(
        normalizeCompanyName(input),
        originalNormalize(input),
        `cache round ${round} mismatch for ${JSON.stringify(input)}`
      );
    }
  }
  console.log("  ✅ cache hits are consistent across 3 rounds");

  console.log("Test 3: documented equivalences still hold");
  assert.strictEqual(
    normalizeCompanyName("ABC Technologies Pvt. Ltd."),
    normalizeCompanyName("ABC Technologies Private Limited")
  );
  assert.strictEqual(
    normalizeCompanyName("ABC Technologies Pvt. Ltd."),
    normalizeCompanyName("abc technologies")
  );
  console.log("  ✅ suffix equivalence preserved");

  console.log("Test 4: companiesMatch behaviour unchanged");
  assert.strictEqual(companiesMatch("Acme Corp", "Acme Corporation"), true);
  assert.strictEqual(companiesMatch("Acme Corp", "Globex"), false);
  assert.strictEqual(companiesMatch("", "Globex"), false);
  assert.strictEqual(companiesMatch(null, undefined), false);
  console.log("  ✅ companiesMatch intact");

  console.log("Test 5: bounded memo does not corrupt results under churn");
  // Push well past the cache cap with distinct inputs, then re-verify a sample.
  // Eviction must never change a result — the function is pure.
  const churn = Array.from({ length: 12_000 }, (_, i) => `Churn Co ${i} Pvt Ltd`);
  for (const c of churn) {
    assert.strictEqual(normalizeCompanyName(c), originalNormalize(c));
  }
  for (const input of CORPUS) {
    assert.strictEqual(
      normalizeCompanyName(input),
      originalNormalize(input),
      `post-eviction mismatch for ${JSON.stringify(input)}`
    );
  }
  console.log("  ✅ 12k distinct inputs + eviction: no result drift");

  console.log("✅ All company normalizer equivalence assertions passed.");
}

runTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});