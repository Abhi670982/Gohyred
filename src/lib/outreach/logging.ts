/**
 * Structured, secret-safe logging for the outreach pipeline.
 *
 * Every line is a single JSON object so a log aggregator can answer
 * "why does this startup have a Gmail icon?" by filtering on fields.
 *
 * REDACTION RULES, enforced here rather than trusted to call sites:
 *  - Values are only ever emitted through an allow-listed key list.
 *  - `email` is redacted to `j***@acme.com` — enough to correlate a provider
 *    result with a stored row, not enough to leak an address into logs.
 *  - No API key ever reaches this module; callers pass booleans only.
 */

import type { EnrichmentStatus, ProviderName, VerificationStatus } from "./constants";

/** Keys safe to emit verbatim. Anything not listed is dropped. */
const ALLOWED_KEYS = [
  "startupId",
  "startupSlug",
  "domain",
  "companyName",
  "status",
  "provider",
  "verificationStatus",
  "verificationMethod",
  "enrichmentId",
  "attempt",
  "attempts",
  "contactsDiscovered",
  "emailsDiscovered",
  "emailsVerified",
  "emailsEligible",
  "duplicates",
  "domainRejected",
  "stoppedAt",
  "stopReason",
  "outcome",
  "errorCategory",
  "durationMs",
  "retryAfterSeconds",
  "creditCost",
  "bbotInvocations",
  "openEnrichInvocations",
  "apolloFallbacks",
  "prospeoFallbacks",
  "providerErrors",
  "providersEnabled",
  "candidateCount",
  "batchSize",
  "skipped",
  "hasPattern",
  "learnedPattern",
  "isStartup",
  "startupConfidence",
  "qualifiedBy",
  "hasOutreachEmail",
  "notification",
  "notes",
  "startupName",
  "considered",
  "qualified",
  "enqueued",
  "deduplicated",
  "onCooldown",
  "rejected",
  "nextAttemptAt",
  "cooldownReason",
  "emailsCreated",
  "emailsUpdated",
  "scanId",
  "target",
  "moduleCount",
  "limit",
  "unknownSkipped",
  "riskFlags",
] as const;

type AllowedKey = (typeof ALLOWED_KEYS)[number];
type Fields = Partial<Record<AllowedKey, string | number | boolean | null>>;

const LEVEL_PREFIX: Record<string, string> = {
  info: "info",
  warn: "warn",
  error: "error",
};

function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "***";
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const head = local.slice(0, 1);
  const tail = local.length > 3 ? local.slice(-1) : "";
  return `${head}${"*".repeat(Math.max(local.length - head.length - tail.length, 1))}${tail}@${domain}`;
}

/** Coerce arbitrary fields into the allow-listed shape. */
function sanitize(fields: Fields): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(fields) as AllowedKey[]) {
    if (!ALLOWED_KEYS.includes(key)) continue;
    const value = fields[key];
    if (value === null || value === undefined) continue;
    out[key] = typeof value === "string" ? value.slice(0, 200) : value;
  }
  return out;
}

function emit(level: "info" | "warn" | "error", event: string, fields: Fields): void {
  const payload = { ts: new Date().toISOString(), level: LEVEL_PREFIX[level], event, ...sanitize(fields) };
  const line = JSON.stringify(payload);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const outreachLog = {
  info: (event: string, fields: Fields = {}) => emit("info", event, fields),
  warn: (event: string, fields: Fields = {}) => emit("warn", event, fields),
  error: (event: string, fields: Fields = {}) => emit("error", event, fields),

  /** Masks the address so a correlation id survives without leaking PII. */
  candidate: (
    event: string,
    fields: Fields & { email?: string },
  ) => {
    const { email, ...rest } = fields;
    emit("info", event, email ? { ...rest, notification: maskEmail(email) } : rest);
  },
};

/**
 * The canonical "why does this startup have a Gmail icon?" line.
 * Emitted once per run so the flag is always explainable from logs alone.
 */
export function logAvailabilityDecision(fields: {
  startupId: string;
  startupSlug?: string | null;
  domain: string;
  isStartup: boolean;
  verificationStatus: VerificationStatus;
  provider: ProviderName | null;
  hasOutreachEmail: boolean;
  emailsEligible: number;
  verificationMethod?: string | null;
}): void {
  outreachLog.info("outreach.availability", {
    startupId: fields.startupId,
    startupSlug: fields.startupSlug ?? null,
    domain: fields.domain,
    isStartup: fields.isStartup,
    provider: fields.provider ?? "NONE",
    verificationStatus: fields.verificationStatus,
    verificationMethod: fields.verificationMethod ?? null,
    hasOutreachEmail: fields.hasOutreachEmail,
    emailsEligible: fields.emailsEligible,
  });
}

/** Summary line for one completed enrichment run. */
export function logRunSummary(fields: {
  startupId: string;
  domain: string;
  status: EnrichmentStatus;
  durationMs?: number;
  contactsDiscovered?: number;
  emailsDiscovered?: number;
  emailsVerified?: number;
  duplicates?: number;
  domainRejected?: number;
  bbotInvocations?: number;
  openEnrichInvocations?: number;
  apolloFallbacks?: number;
  prospeoFallbacks?: number;
  providerErrors?: number;
  emailsCreated?: number;
  eligible?: number;
  metrics?: Readonly<Record<string, number>>;
  stoppedAt?: string | null;
  stopReason?: string | null;
}): void {
  // `metrics` is flattened into the allow-listed keys rather than nested, so a
  // log query never needs to know about a nested shape.
  const { metrics, ...rest } = fields;
  outreachLog.info("outreach.run.summary", {
    ...rest,
    emailsCreated: rest.emailsCreated ?? metrics?.emailsCreated,
    emailsEligible: rest.eligible ?? metrics?.emailsDiscovered,
  } as Fields);
}