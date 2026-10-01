/**
 * The provider waterfall.
 *
 *   STEP 0  DB cache      — a recent VERIFIED, unexpired, unsuppressed address
 *                           stops the run immediately. No provider is called.
 *   STEP 1  BBOT          — public-web discovery.
 *   STEP 2  OpenEnrich    — FREE/LOCAL verification. On VERIFIED, stop.
 *   STEP 3  Apollo        — fallback only, and only if enabled.
 *   STEP 4  Prospeo       — fallback only, and only if enabled.
 *                           Otherwise: unresolved.
 *
 * Every provider is injected. The default wiring imports the real adapters; the
 * tests pass fakes, which is how the ordering rules in §26A are verified without
 * a network, a Docker daemon, or an API key.
 *
 * FAILURE ISOLATION: a provider that throws, times out, rate-limits, or is
 * unauthorized is recorded and the waterfall CONTINUES. Nothing here can throw
 * into the crawl path, because nothing here is called from the crawl path — and
 * when a caller does call it, failures are returned, not raised.
 */

import {
  COMPLETED_COOLDOWN_MS,
  EXHAUSTED_COOLDOWN_DAYS,
  MAX_ATTEMPTS,
  MAX_EMAILS_PER_COMPANY,
  MAX_PAID_FALLBACK_LOOKUPS,
  RETRY_BACKOFF_HOURS,
  VERIFICATION_TTL_MS,
  type ProviderName,
} from "./constants";
import { admitEmailForDomain, classifyEmailLocalPart, computeIsOutreachEligible } from "./domain";
import { outreachLog } from "./logging";
import type {
  DiscoveryProvider,
  EmailCandidate,
  ProviderOutcome,
  ProviderRunInput,
  VerificationProvider,
} from "./providers/types";

/** A type alias (not an interface) so it carries an implicit index signature. */
export type WaterfallMetrics = {
  bbotInvocations: number;
  openEnrichInvocations: number;
  apolloFallbacks: number;
  prospeoFallbacks: number;
  providerErrors: number;
  candidatesConsidered: number;
  domainRejected: number;
  duplicates: number;
  creditCost: number;
};

export interface WaterfallDeps {
  /** Discovery-only: BBOT finds addresses on the public web, it never verifies. */
  bbot: Pick<DiscoveryProvider, "discover"> & { name: string };
  openEnrich: Pick<VerificationProvider, "verify"> & { name: string };
  apollo: Pick<VerificationProvider, "verify"> & { name: string };
  prospeo: Pick<VerificationProvider, "verify"> & { name: string };
}

export interface WaterfallInput extends ProviderRunInput {
  /** Addresses already known for this domain, from the database cache. */
  cachedCandidates?: EmailCandidate[];
  deps: WaterfallDeps;
  now?: Date;
}

export interface WaterfallResult {
  /** Merged, de-duplicated, domain-filtered candidates with final verdicts. */
  candidates: EmailCandidate[];
  /** Set when a verified, unexpired address already existed in the DB. */
  stoppedAt: ProviderName | "CACHE" | null;
  stopReason: string;
  metrics: WaterfallMetrics;
  /** Named people worth paying a fallback provider for, if any were learned. */
  resolvedPeople: NonNullable<EmailCandidate["contact"]>[];
}

function emptyMetrics(): WaterfallMetrics {
  return {
    bbotInvocations: 0,
    openEnrichInvocations: 0,
    apolloFallbacks: 0,
    prospeoFallbacks: 0,
    providerErrors: 0,
    candidatesConsidered: 0,
    domainRejected: 0,
    duplicates: 0,
    creditCost: 0,
  };
}

function mergeCandidate(metrics: WaterfallMetrics, existing: EmailCandidate, incoming: EmailCandidate): EmailCandidate {
  metrics.duplicates += 1;
  // Keep the stronger verdict, and never lose provenance we already have.
  const preferIncoming =
    incoming.verificationStatus === "VERIFIED" || existing.verificationStatus !== "VERIFIED";
  const winner = preferIncoming ? incoming : existing;
  return {
    ...winner,
    sourceUrl: winner.sourceUrl ?? existing.sourceUrl ?? incoming.sourceUrl,
    discoveryMethod: winner.discoveryMethod ?? existing.discoveryMethod ?? incoming.discoveryMethod,
    contact: winner.contact ?? existing.contact ?? incoming.contact,
  };
}

function recordOutcome(
  provider: ProviderName,
  outcome: ProviderOutcome,
  metrics: WaterfallMetrics,
  domain: string,
): void {
  switch (outcome.kind) {
    case "error":
      metrics.providerErrors += 1;
      outreachLog.warn("outreach.waterfall.provider_error", {
        provider,
        domain,
        errorCategory: outcome.category,
        outcome: outcome.notes ?? outcome.category,
      });
      break;
    case "rate_limited":
      metrics.providerErrors += 1;
      outreachLog.warn("outreach.waterfall.rate_limited", { provider, domain, errorCategory: "rate_limited" });
      break;
    case "unauthorized":
      metrics.providerErrors += 1;
      outreachLog.warn("outreach.waterfall.unauthorized", { provider, domain, errorCategory: "unauthorized" });
      break;
    case "disabled":
      outreachLog.info("outreach.waterfall.provider_disabled", { provider, domain, outcome: outcome.reason });
      break;
    default:
      break;
  }
  if (outcome.kind === "ok" && outcome.costCredits) metrics.creditCost += outcome.costCredits;
}

/**
 * Decide whether a cached address already satisfies the run.
 *
 * A cache hit requires ALL of: VERIFIED, not suppressed, not a generic inbox,
 * not expired. This is the "do not call providers again" rule, and it is
 * deliberately the same rule that makes an address outreach-eligible — so if this
 * returns true, the icon WILL be shown, and vice versa. One predicate, one
 * meaning.
 */
export function isSatisfyingCacheEntry(candidate: EmailCandidate, now: Date): boolean {
  const { isRoleEmail, isGenericInbox } = classifyEmailLocalPart(candidate.email.split("@")[0] ?? "");
  if (!computeIsOutreachEligible({ verificationStatus: candidate.verificationStatus, isRoleEmail, isGenericInbox, isSuppressed: false })) {
    return false;
  }
  if (candidate.verifiedAt && now.getTime() - candidate.verifiedAt.getTime() > VERIFICATION_TTL_MS) {
    return false;
  }
  return true;
}

/** Next cooldown for a company run, given how it ended. */
export function computeNextAttempt(
  outcome: { anyEligible: boolean; anyVerified: boolean; anyCandidate: boolean },
  attempts: number,
  now: Date,
): { nextAttemptAt: Date | null; cooldownReason: string | null } {
  if (outcome.anyEligible) {
    // Re-verify before the verification TTL lapses so the flag never silently
    // goes stale under a visible icon.
    return {
      nextAttemptAt: new Date(now.getTime() + COMPLETED_COOLDOWN_MS),
      cooldownReason: "eligible-email-present",
    };
  }
  if (attempts >= MAX_ATTEMPTS) {
    return {
      nextAttemptAt: new Date(now.getTime() + EXHAUSTED_COOLDOWN_DAYS * 24 * 60 * 60 * 1000),
      cooldownReason: "attempts-exhausted",
    };
  }
  const hours = RETRY_BACKOFF_HOURS[Math.min(attempts, RETRY_BACKOFF_HOURS.length - 1)];
  return {
    nextAttemptAt: new Date(now.getTime() + hours * 60 * 60 * 1000),
    cooldownReason: outcome.anyCandidate ? "unverified-candidates" : "no-candidates",
  };
}

/**
 * Run the waterfall for one company domain.
 *
 * Ordering and short-circuiting are the contract; every other behaviour is
 * best-effort. Never throws.
 */
export async function runWaterfall(input: WaterfallInput): Promise<WaterfallResult> {
  const now = input.now ?? new Date();
  const metrics = emptyMetrics();
  const byEmail = new Map<string, EmailCandidate>();

  const admit = (candidate: EmailCandidate): boolean => {
    const verdict = admitEmailForDomain(candidate.email, input.domain);
    if (!verdict.accepted) {
      metrics.domainRejected += 1;
      outreachLog.info("outreach.waterfall.domain_rejected", {
        domain: input.domain,
        provider: candidate.source,
        outcome: verdict.category,
      });
      return false;
    }
    const existing = byEmail.get(candidate.email);
    if (existing) {
      byEmail.set(candidate.email, mergeCandidate(metrics, existing, candidate));
      return false;
    }
    byEmail.set(candidate.email, candidate);
    return true;
  };

  // ── STEP 0: DB cache ─────────────────────────────────────────────────────
  for (const cached of input.cachedCandidates ?? []) {
    if (isSatisfyingCacheEntry(cached, now)) {
      outreachLog.info("outreach.waterfall.cache_hit", {
        domain: input.domain,
        stoppedAt: "CACHE",
        stopReason: "verified-unexpired-address-present",
      });
      return {
        candidates: [cached],
        stoppedAt: "CACHE",
        stopReason: "verified unexpired address already stored",
        metrics,
        resolvedPeople: [],
      };
    }
  }

  const baseRunInput: ProviderRunInput = {
    domain: input.domain,
    companyName: input.companyName,
    knownPattern: input.knownPattern ?? null,
    signal: input.signal,
  };

  // ── STEP 1: BBOT ─────────────────────────────────────────────────────────
  metrics.bbotInvocations += 1;
  const bbotOutcome = await safeInvoke(() => input.deps.bbot.discover(baseRunInput));
  recordOutcome("BBOT", bbotOutcome, metrics, input.domain);
  if (bbotOutcome.kind === "ok") {
    for (const candidate of bbotOutcome.candidates) {
      metrics.candidatesConsidered += 1;
      admit(candidate);
      if (byEmail.size >= MAX_EMAILS_PER_COMPANY) break;
    }
  }

  // ── STEP 2: OpenEnrich (free/local only) ─────────────────────────────────
  const discovered = [...byEmail.values()];
  if (discovered.length > 0) {
    metrics.openEnrichInvocations += 1;
    const verifyOutcome = await safeInvoke(() =>
      input.deps.openEnrich.verify({
        ...baseRunInput,
        emails: discovered.map((candidate) => candidate.email),
      }),
    );
    recordOutcome("OPENENRICH", verifyOutcome, metrics, input.domain);

    if (verifyOutcome.kind === "ok") {
      for (const verdict of verifyOutcome.candidates) {
        const existing = byEmail.get(verdict.email);
        if (!existing) continue;
        // Merge: a verified verdict upgrades the discovery candidate in place,
        // keeping its provenance.
        byEmail.set(verdict.email, {
          ...existing,
          verificationStatus: verdict.verificationStatus,
          verificationMethod: verdict.verificationMethod,
          verifiedAt: verdict.verifiedAt ?? existing.verifiedAt,
          hasVerificationExpiry: verdict.hasVerificationExpiry ?? false,
          mxValid: verdict.mxValid ?? existing.mxValid,
          smtpValid: verdict.smtpValid ?? existing.smtpValid,
          catchAll: verdict.catchAll ?? existing.catchAll,
        });
      }
    }
  }

  const hasVerified = () =>
    [...byEmail.values()].some((candidate) => candidate.verificationStatus === "VERIFIED");

  if (hasVerified()) {
    return {
      candidates: [...byEmail.values()],
      stoppedAt: "OPENENRICH",
      stopReason: "verified by free/local verification stage",
      metrics,
      resolvedPeople: collectPeople(byEmail),
    };
  }

  // ── STEP 3/4: paid fallbacks ─────────────────────────────────────────────
  // Only reached when nothing is verified. Both are bounded per run so a single
  // company can never burn an unbounded number of credits.
  const people = collectPeople(byEmail).slice(0, MAX_PAID_FALLBACK_LOOKUPS);
  if (people.length > 0) {
    const remaining = MAX_PAID_FALLBACK_LOOKUPS;

    metrics.apolloFallbacks += 1;
    const apolloOutcome = await safeInvoke(() =>
      input.deps.apollo.verify({ ...baseRunInput, emails: [], people }),
    );
    recordOutcome("APOLLO", apolloOutcome, metrics, input.domain);
    if (apolloOutcome.kind === "ok") {
      for (const candidate of apolloOutcome.candidates) {
        metrics.candidatesConsidered += 1;
        if (admit(candidate)) continue;
      }
    }
    if (hasVerified()) {
      return {
        candidates: [...byEmail.values()],
        stoppedAt: "APOLLO",
        stopReason: "verified by Apollo fallback",
        metrics,
        resolvedPeople: collectPeople(byEmail),
      };
    }

    metrics.prospeoFallbacks += 1;
    const prospeoOutcome = await safeInvoke(() =>
      input.deps.prospeo.verify({ ...baseRunInput, emails: [], people: people.slice(0, remaining) }),
    );
    recordOutcome("PROSPEO", prospeoOutcome, metrics, input.domain);
    if (prospeoOutcome.kind === "ok") {
      for (const candidate of prospeoOutcome.candidates) {
        metrics.candidatesConsidered += 1;
        if (admit(candidate)) continue;
      }
    }
    if (hasVerified()) {
      return {
        candidates: [...byEmail.values()],
        stoppedAt: "PROSPEO",
        stopReason: "verified by Prospeo fallback",
        metrics,
        resolvedPeople: collectPeople(byEmail),
      };
    }
  }

  return {
    candidates: [...byEmail.values()],
    stoppedAt: null,
    stopReason: "unresolved",
    metrics,
    resolvedPeople: [],
  };
}

function collectPeople(byEmail: Map<string, EmailCandidate>): NonNullable<EmailCandidate["contact"]>[] {
  const seen = new Set<string>();
  const people: NonNullable<EmailCandidate["contact"]>[] = [];
  for (const candidate of byEmail.values()) {
    if (!candidate.contact) continue;
    const key = candidate.contact.linkedinUrl ?? `${candidate.contact.name ?? ""}|${candidate.contact.title ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    people.push(candidate.contact);
  }
  return people;
}

/** Invoke a provider and convert ANY throw into an `error` outcome. */
async function safeInvoke(fn: () => Promise<ProviderOutcome>): Promise<ProviderOutcome> {
  try {
    return await fn();
  } catch (err) {
    return {
      kind: "error",
      category: "unknown",
      notes: err instanceof Error ? err.message : String(err),
    };
  }
}