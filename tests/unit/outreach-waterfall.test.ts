import assert from "assert";
import { computeNextAttempt, isSatisfyingCacheEntry, runWaterfall } from "@/lib/outreach/waterfall";
import type { EmailCandidate, ProviderOutcome, VerificationStatus } from "@/lib/outreach/providers/types";

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: Enrichment waterfall ordering + safety");
console.log("------------------------------------------------------------");

function cand(over: Partial<EmailCandidate> = {}): EmailCandidate {
  return {
    email: "founder@acme.io",
    source: "BBOT",
    verificationStatus: "DISCOVERED",
    verificationMethod: "NONE",
    ...over,
  };
}

type Call = "bbot" | "openenrich" | "apollo" | "prospeo";

function deps(calls: Call[], overrides: Partial<Record<Call, () => Promise<ProviderOutcome>>> = {}) {
  const no = async (): Promise<ProviderOutcome> => ({ kind: "no_result", notes: "" });
  return {
    bbot: { name: "BBOT", discover: wrap("bbot", calls, overrides.bbot ?? (async () => ({ kind: "ok", candidates: [cand()] }))) },
    openEnrich: { name: "OPENENRICH", verify: wrap("openenrich", calls, overrides.openenrich ?? no) },
    apollo: { name: "APOLLO", verify: wrap("apollo", calls, overrides.apollo ?? no) },
    prospeo: { name: "PROSPEO", verify: wrap("prospeo", calls, overrides.prospeo ?? no) },
  };
}

function wrap(who: Call, calls: Call[], fn: () => Promise<ProviderOutcome>) {
  return async () => {
    calls.push(who);
    return fn();
  };
}

const named = (over: Partial<EmailCandidate> = {}) =>
  cand({
    contact: { name: "Priya Sharma", title: "Co-Founder & CEO", linkedinUrl: "https://linkedin.com/in/priya" },
    ...over,
  });

async function runTests() {
  // ── 1. Free/local verification short-circuits the paid chain ────────────
  {
    const calls: Call[] = [];
    const res = await runWaterfall({
      startupId: "s1",
      domain: "acme.io",
      deps: deps(calls, {
        openenrich: async () => ({
          kind: "ok",
          candidates: [{ email: "founder@acme.io", verificationStatus: "VERIFIED", verificationMethod: "SMTP" }],
        }),
      }),
    });
    assert.deepStrictEqual(calls, ["bbot", "openenrich"], `paid fallbacks must be skipped, got ${calls}`);
    assert.strictEqual(res.stoppedAt, "OPENENRICH");
    assert.strictEqual(res.metrics.creditCost, 0, "no credits may be spent before a paid fallback");
    assert.ok(res.candidates.some((x) => x.verificationStatus === "VERIFIED"));
    console.log("✓ 1. Free/local verification short-circuits the paid chain");
  }

  // ── 2. A satisfying cache entry costs zero provider calls ───────────────
  {
    const calls: Call[] = [];
    const res = await runWaterfall({
      startupId: "s1",
      domain: "acme.io",
      cachedCandidates: [cand({ verificationStatus: "VERIFIED", verificationMethod: "SMTP" })],
      deps: deps(calls),
    });
    assert.deepStrictEqual(calls, [], `cache must short-circuit, got ${calls}`);
    assert.strictEqual(res.stoppedAt, "CACHE");
    console.log("✓ 2. A satisfying cache entry short-circuits everything");
  }

  // ── 3. A stale/terminal cache entry does NOT short-circuit ──────────────
  {
    const calls: Call[] = [];
    const res = await runWaterfall({
      startupId: "s1",
      domain: "acme.io",
      cachedCandidates: [
        cand({ verificationStatus: "BOUNCED" as VerificationStatus }),
        cand({ email: "info@acme.io", verificationStatus: "VERIFIED", verificationMethod: "SMTP" }),
      ],
      deps: deps(calls),
    });
    assert.ok(calls.includes("bbot"), "a bounced entry must not stop the run");
    assert.notStrictEqual(res.stoppedAt, "CACHE", "a generic inbox must not satisfy the cache gate");

    // Same predicate as the eligibility rule: generic inbox is never a hit.
    const now = new Date();
    assert.strictEqual(
      isSatisfyingCacheEntry(cand({ email: "careers@acme.io", verificationStatus: "VERIFIED", verificationMethod: "SMTP" }), now),
      true,
      "a role inbox IS a satisfying cache entry",
    );
    assert.strictEqual(
      isSatisfyingCacheEntry(cand({ email: "info@acme.io", verificationStatus: "VERIFIED", verificationMethod: "SMTP" }), now),
      false,
      "a generic inbox must never satisfy the cache gate",
    );
    const expired = cand({ verificationStatus: "VERIFIED", verificationMethod: "SMTP" });
    expired.verifiedAt = new Date(now.getTime() - 400 * 24 * 60 * 60 * 1000);
    assert.strictEqual(isSatisfyingCacheEntry(expired, now), false, "an expired verification must not satisfy the cache");
    console.log("✓ 3. Terminal/stale/generic cache entries do not stop the run");
  }

  // ── 4. Failure isolation: a throwing provider is contained ──────────────
  {
    const calls: Call[] = [];
    const res = await runWaterfall({
      startupId: "s1",
      domain: "acme.io",
      deps: deps(calls, {
        bbot: async () => ({ kind: "ok", candidates: [named()] }),
        openenrich: async () => {
          throw new Error("openenrich crashed");
        },
        apollo: async () => ({
          kind: "ok",
          candidates: [{ email: "cto@acme.io", source: "APOLLO", verificationStatus: "VERIFIED", verificationMethod: "SMTP" }],
        }),
      }),
    });
    assert.strictEqual(res.metrics.providerErrors, 1, "a thrown provider must be counted, not propagated");
    assert.ok(res.candidates.some((x) => x.email === "cto@acme.io"), "the run must continue to the paid stage");
    assert.strictEqual(res.stoppedAt, "APOLLO");
    console.log("✓ 4. A throwing provider is isolated and the chain continues");
  }

  // ── 4b. Cost safety: no discovery => no paid spend, ever ────────────────
  {
    const calls: Call[] = [];
    const res = await runWaterfall({
      startupId: "s1",
      domain: "acme.io",
      deps: deps(calls, {
        bbot: async () => {
          throw new Error("docker not running");
        },
      }),
    });
    assert.deepStrictEqual(calls, ["bbot"], `a dead discovery stage must not cascade into paid calls, got ${calls}`);
    assert.strictEqual(res.metrics.creditCost, 0, "credits must never be spent without a discovered person");
    assert.strictEqual(res.metrics.providerErrors, 1);
    assert.strictEqual(res.stoppedAt, null);
    console.log("✓ 4b. Discovery failure never cascades into a paid lookup");
  }

  // ── 5. Paid ordering: Apollo before Prospeo, and people-gated ───────────
  {
    const calls: Call[] = [];
    await runWaterfall({
      startupId: "s1",
      domain: "acme.io",
      deps: deps(calls, { bbot: async () => ({ kind: "ok", candidates: [named()] }) }),
    });
    assert.deepStrictEqual(calls, ["bbot", "openenrich", "apollo", "prospeo"], `got ${calls}`);
    console.log("✓ 5. Apollo is tried before Prospeo, paid stages are people-gated");
  }

  // ── 6. Paid stages are skipped when there are no named people ───────────
  {
    const calls: Call[] = [];
    const res = await runWaterfall({
      startupId: "s1",
      domain: "acme.io",
      deps: deps(calls, { bbot: async () => ({ kind: "ok", candidates: [cand()] }) }),
    });
    assert.deepStrictEqual(calls, ["bbot", "openenrich"], `no person => no credit spend, got ${calls}`);
    assert.strictEqual(res.stopReason, "unresolved");
    assert.strictEqual(res.metrics.creditCost, 0);
    console.log("✓ 6. An address with no named person never triggers a paid lookup");
  }

  // ── 7. Foreign addresses are filtered at the admission gate ─────────────
  {
    const calls: Call[] = [];
    const res = await runWaterfall({
      startupId: "s1",
      domain: "acme.io",
      deps: deps(calls, {
        bbot: async () => ({
          kind: "ok",
          candidates: [
            { ...named(), email: "someone@gmail.com" },
            { ...named(), email: "founder@acme.io" },
            { ...cand(), email: "person@evil.acme.io.attacker.net" },
          ],
        }),
      }),
    });
    assert.strictEqual(res.metrics.domainRejected, 2, "personal + lookalike domains must be rejected");
    assert.ok(
      res.candidates.every((x) => x.email.endsWith("@acme.io")),
      `only acme.io addresses may survive: ${res.candidates.map((x) => x.email)}`,
    );
    console.log("✓ 7. Foreign / personal / lookalike domains never reach the result");
  }

  // ── 8. Cost accounting: a paid hit is recorded once ────────────────────
  {
    const calls: Call[] = [];
    const res = await runWaterfall({
      startupId: "s1",
      domain: "acme.io",
      deps: deps(calls, {
        bbot: async () => ({ kind: "ok", candidates: [named()] }),
        apollo: async () => ({ kind: "ok", costCredits: 1, candidates: [] }),
        prospeo: async () => ({
          kind: "ok",
          costCredits: 3,
          candidates: [{ email: "vp@acme.io", source: "PROSPEO", verificationStatus: "VERIFIED", verificationMethod: "SMTP" }],
        }),
      }),
    });
    assert.strictEqual(res.metrics.creditCost, 4, "credits from both paid stages must be summed");
    assert.strictEqual(res.metrics.apolloFallbacks, 1);
    assert.strictEqual(res.metrics.prospeoFallbacks, 1);
    assert.strictEqual(res.stoppedAt, "PROSPEO");
    console.log("✓ 8. Credit cost is summed across the paid stages that actually ran");
  }

  // ── 9. Cooldown policy ──────────────────────────────────────────────────
  {
    const now = new Date("2026-10-01T00:00:00.000Z");

    const withEligible = computeNextAttempt({ anyEligible: true, anyVerified: true, anyCandidate: true }, 1, now);
    assert.strictEqual(withEligible.cooldownReason, "eligible-email-present");
    assert.strictEqual(
      withEligible.nextAttemptAt!.getTime(),
      now.getTime() + COMPLETED,
      "a completed company must be re-verified before the TTL lapses",
    );

    const retry = computeNextAttempt({ anyEligible: false, anyVerified: false, anyCandidate: true }, 0, now);
    assert.strictEqual(retry.cooldownReason, "unverified-candidates");
    assert.ok(retry.nextAttemptAt!.getTime() > now.getTime(), "a retry must be scheduled in the future");

    const noCandidates = computeNextAttempt({ anyEligible: false, anyVerified: false, anyCandidate: false }, 0, now);
    assert.strictEqual(noCandidates.cooldownReason, "no-candidates");

    const exhausted = computeNextAttempt({ anyEligible: false, anyVerified: false, anyCandidate: false }, 99, now);
    assert.strictEqual(exhausted.cooldownReason, "attempts-exhausted");
    assert.ok(
      exhausted.nextAttemptAt!.getTime() - now.getTime() > 7 * 24 * 60 * 60 * 1000,
      "an exhausted company must back off for more than a week",
    );
    console.log("✓ 9. Cooldown/backoff policy");
  }

  console.log("\nAll waterfall unit tests passed.");
}

// Imported here so the assertion above reads as a duration, not a magic number.
import { COMPLETED_COOLDOWN_MS as COMPLETED } from "@/lib/outreach/constants";

runTests().catch((err) => {
  console.error("\nFAILED:", err);
  process.exit(1);
});
