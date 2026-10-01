import assert from "assert";
import {
  admitEmailForDomain,
  classifyEmailLocalPart,
  classifyRoleCategory,
  computeIsOutreachEligible,
  isSameBusinessDomain,
  isReverifiable,
  normalizeEmailAddress,
  normalizeHost,
  normalizeOutreachCompanyName,
  splitFullName,
} from "@/lib/outreach/domain";

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: Outreach domain + eligibility rules");
console.log("------------------------------------------------------------");

async function runTests() {
  // ── 1. Normalisation ───────────────────────────────────────────────────
  const normalized = normalizeEmailAddress("  Founder.Name+tag@ACME.io ");
  assert.ok(normalized, "a valid address must normalize");
  assert.strictEqual(normalized.normalizedEmail, "founder.name+tag@acme.io");
  assert.strictEqual(normalized.localPart, "founder.name+tag");
  assert.strictEqual(normalized.domain, "acme.io");

  assert.strictEqual(normalizeEmailAddress("not-an-email"), null);
  assert.strictEqual(normalizeEmailAddress("a@b@c.com"), null);
  assert.strictEqual(normalizeEmailAddress(""), null);
  assert.strictEqual(normalizeEmailAddress(null), null);

  assert.strictEqual(normalizeHost("https://WWW.Acme.IO/careers?x=1"), "acme.io");
  assert.strictEqual(normalizeHost("acme.io."), "acme.io");
  assert.strictEqual(normalizeHost("localhost:3000"), null);
  console.log("✓ 1. Email/host normalisation");

  // ── 2. Business-domain matching ────────────────────────────────────────
  assert.strictEqual(isSameBusinessDomain("acme.io", "acme.io"), true);
  assert.strictEqual(isSameBusinessDomain("www.acme.io", "acme.io"), true);
  // A subdomain of the company's OWN domain is still the company: many startups
  // run mail on mail./team./careers. hosts.
  assert.strictEqual(isSameBusinessDomain("mail.acme.io", "acme.io"), true);
  // A multi-tenant host is NOT a subdomain of the company, so a Notion/Slack/
  // Substack-style address can never be smuggled in as the company's own.
  assert.strictEqual(isSameBusinessDomain("acme.notion.site", "acme.io"), false);
  assert.strictEqual(isSameBusinessDomain("acme.co", "acme.io"), false);
  assert.strictEqual(isSameBusinessDomain("evil-acme.io", "acme.io"), false);
  console.log("✓ 2. Business-domain matching");

  // ── 3. Admission: personal providers, disposable, non-routable ──────────
  const admitted = admitEmailForDomain("Founder@acme.io", "acme.io");
  assert.strictEqual(admitted.accepted, true, admitted.reason);

  const foreign = admitEmailForDomain("Founder@other.io", "acme.io");
  assert.strictEqual(foreign.accepted, false);
  assert.strictEqual(foreign.category, "foreign_domain");

  // A gmail address against a real company fails the domain check first — the
  // stricter of the two rejections wins, which is the point.
  const personal = admitEmailForDomain("someone@gmail.com", "acme.io");
  assert.strictEqual(personal.accepted, false, "a gmail address is never a company address");
  // And even if a company domain were somehow a mailbox provider, the explicit
  // personal-provider rule still rejects it.
  const personalAsCompany = admitEmailForDomain("someone@gmail.com", "gmail.com");
  assert.strictEqual(personalAsCompany.accepted, false);
  assert.strictEqual(personalAsCompany.category, "personal_provider");

  const disposable = admitEmailForDomain("throwaway@mailinator.com", "mailinator.com");
  assert.strictEqual(disposable.accepted, false);
  assert.strictEqual(disposable.category, "disposable");

  const nonRoutable = admitEmailForDomain("dev@example.com", "example.com");
  assert.strictEqual(nonRoutable.accepted, false);
  assert.strictEqual(nonRoutable.category, "non_routable");

  const placeholder = admitEmailForDomain("email_not_unlocked@acme.io", "acme.io");
  assert.strictEqual(placeholder.accepted, false, "Apollo's unlocked-placeholder must never be stored");
  console.log("✓ 3. Admission rules");

  // ── 4. Local-part classification ───────────────────────────────────────
  assert.deepStrictEqual(classifyEmailLocalPart("careers"), {
    isRoleEmail: true,
    isGenericInbox: false,
  });
  assert.deepStrictEqual(classifyEmailLocalPart("info"), {
    isRoleEmail: false,
    isGenericInbox: true,
  });
  assert.deepStrictEqual(classifyEmailLocalPart("priya.sharma"), {
    isRoleEmail: false,
    isGenericInbox: false,
  });
  console.log("✓ 4. Role-inbox vs generic-inbox classification");

  // ── 5. Role tier classification ────────────────────────────────────────
  assert.strictEqual(classifyRoleCategory("Co-Founder & CEO"), "TIER1_EXECUTIVE");
  assert.strictEqual(classifyRoleCategory("Head of Talent"), "TIER2_HIRING");
  assert.strictEqual(classifyRoleCategory("Senior Software Engineer"), "UNKNOWN");
  assert.strictEqual(classifyRoleCategory(null), "UNKNOWN");
  console.log("✓ 5. Role tier classification");

  // ── 6. THE CORE RULE: only VERIFIED, non-generic, live addresses count ─
  const base = { isRoleEmail: false, isGenericInbox: false, isSuppressed: false };

  assert.strictEqual(computeIsOutreachEligible({ ...base, verificationStatus: "VERIFIED" }), true);

  for (const status of [
    "DISCOVERED",
    "PUBLICLY_FOUND",
    "PATTERN_DERIVED",
    "UNKNOWN",
    "RISKY",
    "CATCH_ALL",
    "INVALID",
    "BOUNCED",
    "SUPPRESSED",
  ] as const) {
    assert.strictEqual(
      computeIsOutreachEligible({ ...base, verificationStatus: status }),
      false,
      `${status} must never be outreach-eligible`,
    );
  }

  // A verified GENERIC inbox is stored but never the human outreach target.
  assert.strictEqual(
    computeIsOutreachEligible({
      ...base,
      verificationStatus: "VERIFIED",
      isGenericInbox: true,
    }),
    false,
  );

  // Suppression is terminal even for a verified address.
  assert.strictEqual(
    computeIsOutreachEligible({
      ...base,
      verificationStatus: "VERIFIED",
      isSuppressed: true,
    }),
    false,
  );

  // An EXPIRED verification is not eligible.
  assert.strictEqual(
    computeIsOutreachEligible({
      ...base,
      verificationStatus: "VERIFIED",
      verificationExpiresAt: new Date(Date.now() - 1000),
    }),
    false,
  );
  assert.strictEqual(
    computeIsOutreachEligible({
      ...base,
      verificationStatus: "VERIFIED",
      verificationExpiresAt: new Date(Date.now() + 60_000),
    }),
    true,
  );
  console.log("✓ 6. Outreach eligibility: only live VERIFIED, non-generic, unsuppressed");

  // ── 7. Reverifiable vs terminal statuses ───────────────────────────────
  assert.strictEqual(isReverifiable("CATCH_ALL"), true, "a catch-all can be re-probed");
  assert.strictEqual(isReverifiable("UNKNOWN"), true);
  assert.strictEqual(isReverifiable("BOUNCED"), false, "a bounced address must never be retried");
  assert.strictEqual(isReverifiable("SUPPRESSED"), false);
  console.log("✓ 7. Reverifiable vs terminal statuses");

  // ── 8. Name helpers ────────────────────────────────────────────────────
  assert.deepStrictEqual(splitFullName("Priya Sharma"), {
    firstName: "Priya",
    lastName: "Sharma",
  });
  assert.deepStrictEqual(splitFullName("  Priya   Sharma  "), {
    firstName: "Priya",
    lastName: "Sharma",
  });
  assert.deepStrictEqual(splitFullName(null), { firstName: null, lastName: null });

  // The company-name join key must be stable for the same string in different
  // shapes, because the listing read model matches on it exactly.
  assert.strictEqual(normalizeOutreachCompanyName("Acme  Labs"), "acme labs");
  assert.strictEqual(normalizeOutreachCompanyName("  ACME LABS "), "acme labs");
  assert.strictEqual(normalizeOutreachCompanyName(""), null);
  assert.strictEqual(normalizeOutreachCompanyName(undefined), null);
  console.log("✓ 8. Name + company-name normalisation");

  console.log("\nAll outreach domain/eligibility unit tests passed.");
}

runTests().catch((err) => {
  console.error("\nFAILED:", err);
  process.exit(1);
});
