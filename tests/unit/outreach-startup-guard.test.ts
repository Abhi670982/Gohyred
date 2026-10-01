import assert from "assert";
import {
  evaluateStartupQualification,
  resolveStartupDomain,
  type StartupGuardRow,
} from "@/lib/outreach/guard";
import { describeProviderConfig } from "@/lib/outreach/config";

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: Startup-only enrichment guard (spec §24/§26B)");
console.log("------------------------------------------------------------");

function row(over: Partial<StartupGuardRow> = {}): StartupGuardRow {
  return {
    id: "startup-1",
    name: "Acme Labs",
    slug: "acme-labs",
    domain: "acme.io",
    website: null,
    isDeleted: false,
    isSuspiciousWebsite: false,
    ...over,
  };
}

async function runTests() {
  // ── 1. A qualified startup passes ───────────────────────────────────────
  {
    const verdict = evaluateStartupQualification(row());
    assert.strictEqual(verdict.qualified, true, verdict.reason);
    assert.strictEqual(verdict.domain, "acme.io");
    assert.ok(verdict.startupId === "startup-1");
    console.log("✓ 1. qualified startup with resolvable domain is allowed");
  }

  // ── 2. Missing startup row is blocked ───────────────────────────────────
  {
    const verdict = evaluateStartupQualification(null);
    assert.strictEqual(verdict.qualified, false);
    assert.match(verdict.reason, /not found/i);
    console.log("✓ 2. unknown startup id is blocked");
  }

  // ── 3. Non-startup companies are blocked by the EXISTING classifier ─────
  {
    // The classifier excludes banks, telcos, IT giants, staffing agencies…
    for (const name of [
      "HDFC Bank",
      "Tata Consultancy Services",
      "Airtel Telecom",
      "ABC Staffing Solutions",
    ]) {
      const verdict = evaluateStartupQualification(row({ name }));
      assert.strictEqual(verdict.qualified, false, `"${name}" must not qualify`);
      assert.match(verdict.reason, /not a qualified startup/i);
    }
    console.log("✓ 3. the existing company-classifier rejects non-startups");
  }

  // ── 4. Deleted / suspicious startups are blocked ─────────────────────────
  {
    const deleted = evaluateStartupQualification(row({ isDeleted: true }));
    assert.strictEqual(deleted.qualified, false);
    assert.match(deleted.reason, /soft-deleted/);

    const suspicious = evaluateStartupQualification(row({ isSuspiciousWebsite: true }));
    assert.strictEqual(suspicious.qualified, false);
    assert.match(suspicious.reason, /suspicious/);
    console.log("✓ 4. soft-deleted and suspicious-website startups are blocked");
  }

  // ── 5. No resolvable domain is blocked ───────────────────────────────────
  {
    const noDomain = evaluateStartupQualification(
      row({ domain: null, website: null, name: "Unrelated Startup Name" }),
    );
    assert.strictEqual(noDomain.qualified, false, noDomain.reason);
    assert.match(noDomain.reason, /domain/i);
    console.log("✓ 5. a startup with no resolvable business domain is blocked");
  }

  // ── 6. Domain resolution precedence: domain → website → derived ──────────
  {
    assert.strictEqual(resolveStartupDomain({ domain: " mail.acme.io ", website: null, name: "x" }), "mail.acme.io");
    // A junk domain falls through to website.
    assert.strictEqual(
      resolveStartupDomain({ domain: "not a host", website: "https://www.acme.io/about", name: "x" }),
      "acme.io",
    );
    // Junk websites lose the www, port, path.
    assert.strictEqual(
      resolveStartupDomain({ domain: null, website: "https://acme.io:443/careers", name: "x" }),
      "acme.io",
    );
    console.log("✓ 6. domain resolution: domain → website host → none");
  }

  // ── 7. Secrets: describeProviderConfig leaks no key material ─────────────
  {
    process.env.OUTREACH_ENABLED = "true";
    process.env.APPOLLO_API_KEY = "sk-test-apollo-DO-NOT-LOG";
    process.env.PROSPEO_API_KEY = "sk-test-prospeo-DO-NOT-LOG";
    try {
      const described = describeProviderConfig();
      const serialized = JSON.stringify(described);
      assert.ok(!serialized.includes("sk-test-apollo-DO-NOT-LOG"), "apollo key value must never be reported");
      assert.ok(!serialized.includes("sk-test-prospeo-DO-NOT-LOG"), "prospeo key value must never be reported");
      const apollo = described.providers.find((p) => p.provider === "APOLLO");
      assert.strictEqual(apollo?.enabled, true, "presence must be reported as an enabled boolean");
      console.log("✓ 7. provider config reports presence booleans only, never key values");
    } finally {
      delete process.env.APPOLLO_API_KEY;
      delete process.env.PROSPEO_API_KEY;
      delete process.env.OUTREACH_ENABLED;
    }
  }

  // ── 8. Missing keys disable their provider gracefully (spec §26H) ────────
  {
    process.env.OUTREACH_ENABLED = "true";
    delete process.env.APPOLLO_API_KEY;
    delete process.env.PROSPEO_API_KEY;
    try {
      const described = describeProviderConfig();
      const apollo = described.providers.find((p) => p.provider === "APOLLO");
      const prospeo = described.providers.find((p) => p.provider === "PROSPEO");
      assert.strictEqual(apollo?.enabled, false, "a missing Apollo key must disable Apollo, not crash");
      assert.match(apollo?.reason ?? "", /APPOLLO_API_KEY/);
      assert.strictEqual(prospeo?.enabled, false, "a missing Prospeo key must disable Prospeo, not crash");
      assert.match(prospeo?.reason ?? "", /PROSPEO_API_KEY/);
      console.log("✓ 8. missing API keys disable providers gracefully with a safe reason");
    } finally {
      delete process.env.OUTREACH_ENABLED;
    }
  }

  console.log("\nAll startup-guard unit tests passed.");
}

runTests().catch((err) => {
  console.error("\nFAILED:", err);
  process.exit(1);
});
