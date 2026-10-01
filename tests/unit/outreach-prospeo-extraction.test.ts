import assert from "assert";
import { extractProspeoVerifiedEmail } from "@/lib/outreach/providers/prospeo";

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: Prospeo verified-email extraction gates");
console.log("------------------------------------------------------------");

async function runTests() {
  // ── 1. The happy path ───────────────────────────────────────────────────
  const ok = extractProspeoVerifiedEmail({
    person: {
      email: {
        status: "VERIFIED",
        revealed: true,
        email: "FOUNDER@ACME.IO",
        verification_method: "SMTP",
      },
      current_job_title: "Co-Founder",
      linkedin_url: "https://linkedin.com/in/founder",
    },
    free_enrichment: false,
  });
  assert.strictEqual(ok.verified, true);
  assert.strictEqual(ok.email, "founder@acme.io", "extraction returns the normalized address");
  assert.strictEqual(ok.method, "SMTP");
  assert.strictEqual(ok.title, "Co-Founder");
  assert.strictEqual(ok.linkedinUrl, "https://linkedin.com/in/founder");
  assert.strictEqual(ok.charged, true, "a verified hit on a paid credit is charged");
  console.log("✓ 1. VERIFIED + revealed + unmasked is the only accepting path");

  // ── 2. The `revealed` gate ──────────────────────────────────────────────
  // This is THE trap: `revealed: false` still returns a non-empty, syntactically
  // valid masked snippet. A truthiness check on `email` would accept it.
  const notRevealed = extractProspeoVerifiedEmail({
    person: { email: { status: "VERIFIED", revealed: false, email: "eoghan.*****@intercom.com" } },
    free_enrichment: true,
  });
  assert.strictEqual(notRevealed.verified, false);
  assert.strictEqual(notRevealed.email, null, "an un-revealed response is worthless");
  assert.strictEqual(notRevealed.charged, false, "free_enrichment means a miss is not charged");
  console.log("✓ 2. revealed=false never yields an address");

  // ── 3. The status gate ──────────────────────────────────────────────────
  const unavailable = extractProspeoVerifiedEmail({
    person: { email: { status: "UNAVAILABLE", revealed: true, email: "founder@acme.io" } },
    free_enrichment: true,
  } as never);
  assert.strictEqual(unavailable.verified, false);
  assert.strictEqual(unavailable.email, null);
  assert.match(unavailable.reason, /UNAVAILABLE/);
  console.log("✓ 3. status must be VERIFIED");

  // ── 4. Masked values are rejected even when revealed is true ────────────
  const masked = extractProspeoVerifiedEmail({
    person: { email: { status: "VERIFIED", revealed: true, email: "f*****@acme.io" } },
    free_enrichment: true,
  });
  assert.strictEqual(masked.email, null, "a masked value is never a deliverable address");
  assert.match(masked.reason, /masked/);

  // ── 5. Malformed / partial values ───────────────────────────────────────
  for (const bad of ["@acme.io", "not-an-email", "", "   "]) {
    const res = extractProspeoVerifiedEmail({
      person: { email: { status: "VERIFIED", revealed: true, email: bad } },
      free_enrichment: true,
    });
    assert.strictEqual(res.email, null, `"${bad}" must not become an address`);
    assert.strictEqual(res.verified, false);
  }

  const noEmailObject = extractProspeoVerifiedEmail({
    person: { first_name: "Eoghan" },
    free_enrichment: true,
  });
  assert.strictEqual(noEmailObject.email, null);
  assert.strictEqual(noEmailObject.verified, false);

  const noPerson = extractProspeoVerifiedEmail({ free_enrichment: true });
  assert.strictEqual(noPerson.email, null);
  assert.strictEqual(noPerson.verified, false);
  console.log("✓ 5. Malformed, absent-email and no-person responses");

  // ── 6. NO_MATCH / INVALID_API_KEY arrive as HTTP 400 ────────────────────
  // A normal, uncharged miss must NOT be reported as a provider failure.
  const noMatch = extractProspeoVerifiedEmail({ error: true, error_code: "NO_MATCH" } as never);
  assert.strictEqual(noMatch.verified, false);
  assert.strictEqual(noMatch.email, null);
  assert.strictEqual(noMatch.charged, false);
  assert.match(noMatch.reason, /NO_MATCH/);

  const badKey = extractProspeoVerifiedEmail({ error: true, error_code: "INVALID_API_KEY" } as never);
  assert.strictEqual(badKey.verified, false);
  assert.strictEqual(badKey.email, null);
  assert.match(badKey.reason, /INVALID_API_KEY/);
  console.log("✓ 6. 400-class error bodies: NO_MATCH is a miss, not a crash");

  console.log("\nAll Prospeo extraction unit tests passed.");
}

runTests().catch((err) => {
  console.error("\nFAILED:", err);
  process.exit(1);
});
