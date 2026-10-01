import assert from "assert";
import { shouldDowngrade, prepareCandidate } from "@/lib/outreach/persist";

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: Outreach persistence — downgrade + admission");
console.log("------------------------------------------------------------");

async function runTests() {
  // ── 1. A weaker provider must never overwrite a stronger verdict ─────────
  {
    assert.strictEqual(shouldDowngrade("VERIFIED", "DISCOVERED"), true, "DISCOVERED over VERIFIED must be skipped");
    assert.strictEqual(shouldDowngrade("VERIFIED", "BOUNCED"), true);
    assert.strictEqual(shouldDowngrade("UNKNOWN", "VERIFIED"), false, "an upgrade must be applied");
    assert.strictEqual(shouldDowngrade("DISCOVERED", "DISCOVERED"), false, "same rank is refreshed, not skipped");
    assert.strictEqual(shouldDowngrade("CATCH_ALL", "UNKNOWN"), false, "UNKNOWN outranks CATCH_ALL");
    console.log("✓ 1. status rank protects VERIFIED from weaker re-findings");
  }

  // ── 2. prepareCandidate: the final admission gate before the DB ──────────
  {
    const good = prepareCandidate(
      {
        email: "Founder@Acme.io",
        source: "BBOT",
        verificationStatus: "VERIFIED",
        verificationMethod: "OPENENRICH_SMTP",
        hasVerificationExpiry: true,
      },
      "acme.io",
    );
    assert.ok(good, "a verified founder address must be stored");
    assert.strictEqual(good.normalizedEmail, "founder@acme.io");
    assert.strictEqual(good.isOutreachEligible, true);
    assert.ok(good.verificationExpiresAt, "a verified address carries a re-verification deadline");

    const generic = prepareCandidate(
      {
        email: "info@acme.io",
        source: "BBOT",
        verificationStatus: "VERIFIED",
        verificationMethod: "OPENENRICH_SMTP",
        hasVerificationExpiry: true,
      },
      "acme.io",
    );
    assert.ok(generic, "a generic inbox is stored…");
    assert.strictEqual(generic.isOutreachEligible, false, "…but never flagged outreach-eligible");

    const foreign = prepareCandidate(
      { email: "someone@gmail.com", source: "BBOT", verificationStatus: "PUBLICLY_FOUND", verificationMethod: "BBOT_PUBLIC_SOURCE" },
      "acme.io",
    );
    assert.strictEqual(foreign, null, "a foreign address is never stored");

    const unverified = prepareCandidate(
      {
        email: "ceo@acme.io",
        source: "APOLLO",
        verificationStatus: "VERIFIED",
        verificationMethod: "APOLLO",
        hasVerificationExpiry: true,
      },
      "acme.io",
    );
    assert.strictEqual(unverified?.isOutreachEligible, true);
    console.log("✓ 2. prepareCandidate enforces domain + eligibility rules");
  }

  console.log("\nAll persist-rules unit tests passed.");
}

runTests().catch((err) => {
  console.error("\nFAILED:", err);
  process.exit(1);
});
