/**
 * One company, one enrichment run. The `executeBackgroundOutreach` equivalent.
 *
 * This is the only place the waterfall is wired to real providers, the database,
 * and the ledger. It is invoked by `src/workers/outreach-worker.ts` and by the
 * backfill script, never by a web request.
 *
 * NEVER THROWS. Every failure is turned into a ledger status so the worker does
 * not retry a company that is structurally unable to succeed (not a startup, no
 * domain, provider misconfigured) and so ops can see why a company has no icon.
 */

import {
  COMPLETED_COOLDOWN_MS,
  EXHAUSTED_COOLDOWN_DAYS,
  MAX_ATTEMPTS,
  RETRY_BACKOFF_HOURS,
  VERIFICATION_TTL_MS,
  type EnrichmentStatus,
  type ProviderName,
} from "./constants";
import { prisma } from "@/lib/prisma";
import { assertStartupQualified, NotAQualifiedStartupError } from "./guard";
import { outreachLog, logAvailabilityDecision, logRunSummary } from "./logging";
import { persistCandidates, refreshAvailability } from "./persist";
import { invalidateAvailabilityCache } from "./availability";
import { invalidateStartupRadarCache } from "@/lib/startup-radar/cache";
import { computeNextAttempt, runWaterfall, type WaterfallDeps, type WaterfallResult } from "./waterfall";
import { normalizeOutreachCompanyName } from "./domain";
import type { EmailCandidate } from "./providers/types";
import type { OutreachJobData } from "./queue";

/** Providers are imported lazily so a test of this file needs no Docker/key. */
async function defaultDeps(): Promise<WaterfallDeps> {
  const [bbot, openenrich, apollo, prospeo] = await Promise.all([
    import("./providers/bbot").then((m) => m.bbotDiscoveryProvider),
    import("./providers/openenrich").then((m) => m.openEnrichVerificationProvider),
    import("./providers/apollo").then((m) => m.apolloEnrichmentProvider),
    import("./providers/prospeo").then((m) => m.prospeoEnrichmentProvider),
  ]);
  return {
    bbot: { name: "BBOT", discover: (input) => bbot.discover(input) },
    openEnrich: { name: "OPENENRICH", verify: (input) => openenrich.verify(input) },
    apollo: { name: "APOLLO", verify: (input) => apollo.verify(input) },
    prospeo: { name: "PROSPEO", verify: (input) => prospeo.verify(input) },
  };
}

export interface RunResult {
  status: EnrichmentStatus;
  reason: string;
  stoppedAt: ProviderName | "CACHE" | null;
  startupId: string;
  domain: string;
  emailsCreated: number;
  eligible: number;
  providerErrors: number;
  skipped?: boolean;
}

/** Rebuild a candidate from a stored row, for STEP 0 cache evaluation. */
function rowToCandidate(row: {
  email: string;
  verificationStatus: string;
  verificationMethod: string;
  verifiedAt: Date | null;
  isSuppressed: boolean;
  source: string;
  sourceUrl: string | null;
  discoveryMethod: string | null;
}): EmailCandidate {
  return {
    email: row.email,
    source: row.source as EmailCandidate["source"],
    sourceUrl: row.sourceUrl ?? undefined,
    discoveryMethod: row.discoveryMethod ?? undefined,
    verificationStatus: row.verificationStatus as EmailCandidate["verificationStatus"],
    verificationMethod: row.verificationMethod as EmailCandidate["verificationMethod"],
    verifiedAt: row.verifiedAt ?? undefined,
    hasVerificationExpiry: true,
  };
}

/**
 * Cross-startup domain dedupe. Two Startup rows can resolve to one domain
 * (rebrand, alias, "Foo" vs "Foo, Inc."). The domain is UNIQUE on the ledger,
 * so a second startup must not run a second paid scan — it mirrors the verified
 * addresses instead.
 */
async function mirrorDomainEmails(
  sourceStartupId: string,
  targetStartupId: string,
  domain: string,
): Promise<number> {
  const source = await prisma.contactEmail.findMany({
    where: {
      startupId: sourceStartupId,
      domain,
      isOutreachEligible: true,
      isSuppressed: false,
      verificationStatus: "VERIFIED",
      OR: [{ verificationExpiresAt: null }, { verificationExpiresAt: { gt: new Date() } }],
    },
  });
  if (source.length === 0) return 0;

  let copied = 0;
  for (const row of source) {
    // contactId is intentionally left null: a CompanyContact belongs to exactly
    // one startup, and cross-startup contact rows would duplicate identity.
    await prisma.contactEmail
      .create({
        data: {
          startupId: targetStartupId,
          contactId: null,
          email: row.email,
          normalizedEmail: row.normalizedEmail,
          domain: row.domain,
          source: row.source,
          sourceUrl: row.sourceUrl,
          discoveryMethod: row.discoveryMethod ? `${row.discoveryMethod} (mirrored)` : "domain-mirror",
          verificationStatus: row.verificationStatus,
          verificationMethod: row.verificationMethod,
          verifiedAt: row.verifiedAt,
          verificationExpiresAt: row.verificationExpiresAt,
          mxValid: row.mxValid,
          smtpValid: row.smtpValid,
          catchAll: row.catchAll,
          disposable: row.disposable,
          isRoleEmail: row.isRoleEmail,
          isGenericInbox: row.isGenericInbox,
          isOutreachEligible: row.isOutreachEligible,
        },
      })
      .then(() => {
        copied += 1;
      })
      .catch(() => {});
  }
  return copied;
}

export async function executeOutreachForCompany(
  data: OutreachJobData,
  overrides?: { deps?: WaterfallDeps; now?: Date },
): Promise<RunResult> {
  const now = overrides?.now ?? new Date();
  const base: RunResult = {
    status: "FAILED",
    reason: "",
    stoppedAt: null,
    startupId: data.startupId,
    domain: data.domain,
    emailsCreated: 0,
    eligible: 0,
    providerErrors: 0,
  };

  // ── GUARD: startup-only. Before any provider or ledger write. ─────────────
  let qualified: Awaited<ReturnType<typeof assertStartupQualified>>;
  try {
    qualified = await assertStartupQualified(data.startupId);
  } catch (err) {
    if (err instanceof NotAQualifiedStartupError) {
      outreachLog.info("outreach.run.skipped", {
        startupId: data.startupId,
        domain: data.domain,
        isStartup: false,
        qualifiedBy: "company-classifier",
        outcome: err.verdict.reason,
      });
      return { ...base, status: "SKIPPED", reason: err.verdict.reason, skipped: true };
    }
    return { ...base, reason: "guard error" };
  }

  const domain = qualified.domain;

  // ── LEDGER: find or create the run row, and honour the cooldown. ─────────
  const existingByDomain = await prisma.companyEmailEnrichment.findUnique({
    where: { domain },
    select: { id: true, startupId: true, status: true, attempts: true, nextAttemptAt: true, cooldownReason: true, hasOutreachEmail: true, outreachCount: true },
  });

  // Another startup already owns this domain: mirror, do not re-scan.
  if (existingByDomain && existingByDomain.startupId !== data.startupId) {
    const mirrored = await mirrorDomainEmails(existingByDomain.startupId, data.startupId, domain);
    const availability = await refreshAvailability(prisma, data.startupId);
    await prisma.companyEmailEnrichment
      .update({
        where: { domain },
        data: {
          hasOutreachEmail: availability.has || existingByDomain.hasOutreachEmail,
          outreachCount: Math.max(availability.count, existingByDomain.outreachCount),
          outreachUpdatedAt: new Date(),
        },
      })
      .catch(() => {});
    invalidateAvailabilityCache(normalizeOutreachCompanyName(qualified.startupName));
    outreachLog.info("outreach.run.domain_mirrored", {
      startupId: data.startupId,
      domain,
      outcome: "cross-startup-domain-dedupe",
      emailsCreated: mirrored,
    });
    return {
      ...base,
      status: mirrored > 0 || availability.has ? "COMPLETED" : "PARTIAL",
      reason: "mirrored addresses from another startup on the same domain",
      stoppedAt: "CACHE",
      eligible: availability.count,
      emailsCreated: mirrored,
    };
  }

  let enrichment = existingByDomain;
  if (!enrichment) {
    enrichment = await prisma.companyEmailEnrichment.create({
      data: {
        startupId: data.startupId,
        domain,
        companyName: qualified.startupName ?? data.startupName,
        status: "RUNNING",
        attempts: 1,
        lastAttemptAt: now,
      },
      select: { id: true, startupId: true, status: true, attempts: true, nextAttemptAt: true, cooldownReason: true, hasOutreachEmail: true, outreachCount: true },
    });
  } else {
    // Cooldown ledger: do not re-run a company that already succeeded or is
    // still backing off.
    if (enrichment.nextAttemptAt && enrichment.nextAttemptAt.getTime() > now.getTime()) {
      outreachLog.info("outreach.run.cooldown", {
        startupId: data.startupId,
        domain,
        outcome: enrichment.cooldownReason ?? "cooldown-active",
        nextAttemptAt: enrichment.nextAttemptAt.toISOString(),
      });
      return {
        ...base,
        status: enrichment.status === "COMPLETED" ? "COMPLETED" : "RETRY_SCHEDULED",
        reason: `cooldown active until ${enrichment.nextAttemptAt.toISOString()}`,
        stoppedAt: null,
      };
    }

    const attempts = enrichment.attempts + 1;
    if (enrichment.status !== "COMPLETED" && attempts > MAX_ATTEMPTS) {
      await prisma.companyEmailEnrichment.update({
        where: { id: enrichment.id },
        data: {
          status: "FAILED",
          attempts,
          lastAttemptAt: now,
          nextAttemptAt: new Date(now.getTime() + EXHAUSTED_COOLDOWN_DAYS * 86_400_000),
          cooldownReason: "attempts-exhausted",
          lastErrorCategory: "attempts_exhausted",
        },
      });
      outreachLog.info("outreach.run.exhausted", { startupId: data.startupId, domain, outcome: "attempts-exhausted" });
      return { ...base, status: "FAILED", reason: "attempts exhausted" };
    }

    await prisma.companyEmailEnrichment.update({
      where: { id: enrichment.id },
      data: { status: "RUNNING", attempts, lastAttemptAt: now },
    });
    enrichment = { ...enrichment, status: "RUNNING", attempts };
  }

  const startedAt = Date.now();

  try {
    // ── STEP 0 input: what the database already knows. ──────────────────────
    const cachedRows = await prisma.contactEmail.findMany({
      where: {
        startupId: data.startupId,
        isSuppressed: false,
        OR: [
          { verificationExpiresAt: null },
          { verificationExpiresAt: { gt: new Date(now.getTime() - VERIFICATION_TTL_MS) } },
        ],
      },
      select: {
        email: true,
        verificationStatus: true,
        verificationMethod: true,
        verifiedAt: true,
        isSuppressed: true,
        source: true,
        sourceUrl: true,
        discoveryMethod: true,
      },
    });

    const knownPattern = await prisma.companyEmailEnrichment
      .findUnique({ where: { domain }, select: { learnedPattern: true } })
      .then((row) => row?.learnedPattern ?? null)
      .catch(() => null);

    const result: WaterfallResult = await runWaterfall({
      domain,
      companyName: qualified.startupName ?? data.startupName,
      cachedCandidates: cachedRows.map(rowToCandidate),
      knownPattern,
      deps: overrides?.deps ?? (await defaultDeps()),
      now,
    });

    // ── PERSIST (idempotent, keyed on the unique constraints). ──────────────
    const persisted = await persistCandidates(prisma, {
      startupId: data.startupId,
      enrichmentId: enrichment.id,
      companyDomain: domain,
      candidates: result.candidates,
    });

    const availability = await refreshAvailability(prisma, data.startupId);
    // The availability cache is keyed by the outreachName JOIN KEY, not the
    // raw display name — invalidating with the wrong key leaves a stale icon
    // (or hides a fresh one) until the TTL expires.
    invalidateAvailabilityCache(normalizeOutreachCompanyName(qualified.startupName));
    // The Startup Radar dataset embeds `hasOutreachEmail`, so a change must
    // invalidate that cache or the radar shows a stale icon until it expires.
    await invalidateStartupRadarCache().catch(() => {});

    const anyVerified = result.candidates.some((c) => c.verificationStatus === "VERIFIED");
    const anyCandidate = result.candidates.length > 0;
    const next = computeNextAttempt(
      { anyEligible: availability.has, anyVerified, anyCandidate },
      enrichment.attempts,
      now,
    );

    const status: EnrichmentStatus = availability.has
      ? "COMPLETED"
      : anyCandidate || anyVerified
        ? "PARTIAL"
        : result.metrics.providerErrors > 0
          ? "RETRY_SCHEDULED"
          : "PARTIAL";

    // THE explainability line (spec §22): answer "why does this startup have a
    // Gmail icon?" from logs alone. Emitted once per run with the winning
    // provider/verdict — or their absence, which is equally informative.
    const winning = result.candidates.find((c) => c.verificationStatus === "VERIFIED");
    logAvailabilityDecision({
      startupId: data.startupId,
      domain,
      isStartup: true,
      verificationStatus: winning?.verificationStatus ??
        result.candidates[0]?.verificationStatus ?? "DISCOVERED",
      provider: (result.stoppedAt && result.stoppedAt !== "CACHE" ? result.stoppedAt : null) ?? winning?.source ?? "NONE",
      hasOutreachEmail: availability.has,
      emailsEligible: availability.count,
      verificationMethod: winning?.verificationMethod ?? null,
    });

    await prisma.companyEmailEnrichment.update({
      where: { id: enrichment.id },
      data: {
        status,
        nextAttemptAt: next.nextAttemptAt,
        cooldownReason: next.cooldownReason,
        lastSuccessfulAt: availability.has ? now : null,
        lastProvider: (result.stoppedAt && result.stoppedAt !== "CACHE" ? result.stoppedAt : null) ?? undefined,
        lastDurationMs: Date.now() - startedAt,
        contactsDiscovered: persisted.contactsCreated,
        emailsDiscovered: persisted.emailsCreated,
        emailsVerified: result.candidates.filter((c) => c.verificationStatus === "VERIFIED").length,
        duplicateCount: persisted.duplicates,
        domainRejected: result.metrics.domainRejected + persisted.domainRejected,
        bbotInvocations: result.metrics.bbotInvocations,
        openEnrichInvocations: result.metrics.openEnrichInvocations,
        apolloFallbacks: result.metrics.apolloFallbacks,
        prospeoFallbacks: result.metrics.prospeoFallbacks,
        providerErrors: result.metrics.providerErrors,
        lastErrorCategory: result.metrics.providerErrors > 0 ? "provider_error" : null,
        lastError: null,
        hasOutreachEmail: availability.has,
        outreachCount: availability.count,
        outreachUpdatedAt: new Date(),
      },
    });

    logRunSummary({
      startupId: data.startupId,
      domain,
      status,
      stoppedAt: result.stoppedAt,
      metrics: result.metrics,
      emailsCreated: persisted.emailsCreated,
      eligible: availability.count,
    });

    return {
      ...base,
      status,
      reason: result.stopReason,
      stoppedAt: result.stoppedAt,
      eligible: availability.count,
      emailsCreated: persisted.emailsCreated,
      providerErrors: result.metrics.providerErrors,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const category = /timeout|abort/i.test(message)
      ? "timeout"
      : /provider|fetch|network|econn/i.test(message)
        ? "provider_error"
        : "unknown";
    const attempts = enrichment.attempts;
    const hours = RETRY_BACKOFF_HOURS[Math.min(attempts, RETRY_BACKOFF_HOURS.length - 1)];

    await prisma.companyEmailEnrichment
      .update({
        where: { id: enrichment.id },
        data: {
          status: "RETRY_SCHEDULED",
          lastError: message.slice(0, 500),
          lastErrorCategory: category,
          nextAttemptAt: new Date(now.getTime() + hours * 3_600_000),
          cooldownReason: category,
          lastDurationMs: Date.now() - startedAt,
        },
      })
      .catch(() => {});

    outreachLog.warn("outreach.run.failed", {
      startupId: data.startupId,
      domain,
      errorCategory: category,
      notes: message.slice(0, 200),
    });

    return { ...base, status: "RETRY_SCHEDULED", reason: category };
  }
}

/** Re-exported so the worker does not need to import two modules. */
export { COMPLETED_COOLDOWN_MS };
