/**
 * security-events.ts — durable, append-only security audit trail.
 *
 * Every authentication, identity, privilege and abuse-control decision lands
 * here as a narrow row so that brute force, credential stuffing, signup
 * farming, reset bombing, disposable-domain abuse, suspicious linking and
 * privilege changes are all investigable after the fact.
 *
 * Hard rules enforced by this module:
 *   - NEVER store a secret. The `metadata` bag is filtered against a denylist
 *     and a size cap; identifiers are hashed; IP is stored (needed for abuse
 *     investigation) but only ever logged in masked form.
 *   - NEVER throw into a request path. A failed audit write is logged and
 *     dropped; it must not break the user's operation.
 *   - NO WRITE AMPLIFICATION. High-volume event types (rate-limit rejections,
 *     captcha failures) are de-duplicated per (type, key) within a short
 *     process-local window so a flood produces one row per window, not one per
 *     request.
 */

import { prisma } from "../prisma";
import { hashIdentifier } from "./email";

export const SecurityEventType = {
  // Authentication
  SIGNUP_ATTEMPT: "signup_attempt",
  SIGNUP_SUCCESS: "signup_success",
  SIGNUP_BLOCKED: "signup_blocked",
  LOGIN_SUCCESS: "login_success",
  LOGIN_FAILURE: "login_failure",
  LOGOUT: "logout",
  // Verification / reset dispatch
  VERIFICATION_SENT: "verification_sent",
  VERIFICATION_COMPLETED: "verification_completed",
  VERIFICATION_RESEND_BLOCKED: "verification_resend_blocked",
  PASSWORD_RESET_REQUESTED: "password_reset_requested",
  PASSWORD_RESET_BLOCKED: "password_reset_blocked",
  PASSWORD_RESET_COMPLETED: "password_reset_completed",
  PASSWORD_CHANGED: "password_changed",
  // Identity
  EMAIL_CHANGE_REQUESTED: "email_change_requested",
  EMAIL_CHANGE_COMPLETED: "email_change_completed",
  EMAIL_CHANGE_REJECTED: "email_change_rejected",
  EMAIL_CHANGE_CANCELLED: "email_change_cancelled",
  ACCOUNT_LINKED: "account_linked",
  ACCOUNT_LINK_REJECTED: "account_link_rejected",
  IDENTITY_SYNCED: "identity_synced",
  // Abuse controls
  RATE_LIMIT_BLOCKED: "rate_limit_blocked",
  CAPTCHA_CHALLENGE_ISSUED: "captcha_challenge_issued",
  CAPTCHA_FAILED: "captcha_failed",
  DISPOSABLE_EMAIL_BLOCKED: "disposable_email_blocked",
  SUSPICIOUS_ACTIVITY: "suspicious_activity",
  CSRF_REJECTED: "csrf_rejected",
  PROVIDER_ERROR: "security_provider_error",
  RATE_LIMIT_DEGRADED: "rate_limit_degraded",
  // Administrative
  ADMIN_PROVISIONED: "admin_provisioned",
  ADMIN_ROLE_GRANTED: "admin_role_granted",
  ADMIN_ROLE_REVOKED: "admin_role_revoked",
  ADMIN_ELEVATION_GRANTED: "admin_elevation_granted",
  ADMIN_MFA_SUCCESS: "admin_mfa_success",
  ADMIN_MFA_FAILURE: "admin_mfa_failure",
  ADMIN_STEP_UP: "admin_step_up",
  // Account lifecycle
  ACCOUNT_DELETED: "account_deleted",
  ACCOUNT_SUSPENDED: "account_suspended",
  ACCOUNT_REINSTATED: "account_reinstated",
  SECURITY_EVENTS_PRUNED: "security_events_pruned",
} as const;

export type SecurityEventTypeValue =
  (typeof SecurityEventType)[keyof typeof SecurityEventType];

export type SecurityOutcome = "info" | "success" | "failure" | "blocked" | "denied";

export interface SecurityEventInput {
  type: SecurityEventTypeValue;
  outcome?: SecurityOutcome;
  userId?: string | null;
  clerkUserId?: string | null;
  /**
   * The abuse subject: a normalized email, an IP, a Clerk user id, etc.
   * Hashed before storage — pass the raw value, never a prebuilt hash,
   * unless you intentionally want to correlate across sources.
   */
  identifier?: string | null;
  /** Set explicitly when the identifier has already been hashed. */
  identifierHash?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  riskScore?: number | null;
  metadata?: Record<string, string | number | boolean | null> | null;
  /**
   * De-duplication key for high-volume events. Events sharing a
   * `dedupeKey` within `dedupeWindowMs` are dropped (one row per window).
   */
  dedupeKey?: string | null;
  dedupeWindowMs?: number;
}

/** Metadata keys that must never be persisted, whatever a caller passes. */
const FORBIDDEN_METADATA_KEYS = new Set([
  "password",
  "newpassword",
  "currentpassword",
  "passwordhash",
  "token",
  "sessiontoken",
  "refreshtoken",
  "accesstoken",
  "idtoken",
  "apitoken",
  "secret",
  "clientsecret",
  "mfasecret",
  "totpsecret",
  "encryptedsecret",
  "captchatoken",
  "verificationcode",
  "resetcode",
  "otp",
  "recoverycode",
  "cookie",
  "authorization",
  "clerksecret",
  "encryptionkey",
]);

const MAX_METADATA_KEYS = 12;
const MAX_METADATA_VALUE_LENGTH = 200;
const MAX_USER_AGENT_LENGTH = 300;

/** Event types that would otherwise create one row per request under attack. */
const HIGH_VOLUME_TYPES = new Set<string>([
  SecurityEventType.RATE_LIMIT_BLOCKED,
  SecurityEventType.CAPTCHA_FAILED,
  SecurityEventType.CSRF_REJECTED,
  SecurityEventType.LOGIN_FAILURE,
  SecurityEventType.SIGNUP_ATTEMPT,
  SecurityEventType.PASSWORD_RESET_REQUESTED,
]);

const defaultDedupeWindowMs = 60_000;
const dedupeCache = new Map<string, number>();

/**
 * Filter a metadata bag before it reaches the database.
 *
 * Exported so the denylist behaviour is directly testable — this function is the
 * only thing standing between an accidental `metadata: { token }` and a durable
 * copy of a credential in an audit table.
 */
export function sanitizeSecurityEventMetadata(
  metadata: SecurityEventInput["metadata"],
): Record<string, string | number | boolean | null> | undefined {
  if (!metadata) return undefined;
  const out: Record<string, string | number | boolean | null> = {};
  let count = 0;
  for (const [rawKey, rawValue] of Object.entries(metadata)) {
    if (count >= MAX_METADATA_KEYS) break;
    const key = rawKey.toLowerCase();
    if (FORBIDDEN_METADATA_KEYS.has(key) || key.includes("secret") || key.includes("token")) {
      continue;
    }
    if (rawValue === null || typeof rawValue === "number" || typeof rawValue === "boolean") {
      out[key] = rawValue;
    } else if (typeof rawValue === "string") {
      out[key] = rawValue.slice(0, MAX_METADATA_VALUE_LENGTH);
    } else {
      continue;
    }
    count += 1;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function shouldDedupe(input: SecurityEventInput): boolean {
  if (!input.dedupeKey) return false;
  const now = Date.now();
  const windowMs = input.dedupeWindowMs ?? defaultDedupeWindowMs;
  const cacheKey = `${input.type}:${input.dedupeKey}`;
  const last = dedupeCache.get(cacheKey);
  if (last !== undefined && now - last < windowMs) return true;
  // Bound the map: opportunistic sweep keeps a long-lived process bounded.
  if (dedupeCache.size > 5000) {
    for (const [k, v] of dedupeCache) {
      if (now - v > 10 * 60_000) dedupeCache.delete(k);
    }
  }
  dedupeCache.set(cacheKey, now);
  return false;
}

/**
 * Record a security event. Never throws; resolves to true when a row was
 * written, false when it was suppressed or the write failed.
 */
export async function recordSecurityEvent(input: SecurityEventInput): Promise<boolean> {
  if (process.env.SECURITY_EVENTS_ENABLED === "false") return false;
  if (HIGH_VOLUME_TYPES.has(input.type) && shouldDedupe(input)) return false;

  const identifierHash =
    input.identifierHash ?? (input.identifier ? hashIdentifier(input.identifier) : null);

  try {
    await prisma.securityEvent.create({
      data: {
        type: input.type,
        outcome: input.outcome ?? "info",
        userId: input.userId ?? null,
        clerkUserId: input.clerkUserId ?? null,
        identifierHash,
        ipAddress: input.ip ? input.ip.slice(0, 64) : null,
        userAgent: input.userAgent ? input.userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
        riskScore:
          typeof input.riskScore === "number" && Number.isFinite(input.riskScore)
            ? Math.max(0, Math.min(100, Math.round(input.riskScore)))
            : null,
        metadata: sanitizeSecurityEventMetadata(input.metadata) ?? undefined,
      },
      select: { id: true },
    });
    return true;
  } catch (err) {
    // Audit must never break the request. Also tolerates environments where the
    // migration has not been applied yet (logged once per burst by rate).
    console.error(
      `[SecurityEvents] failed to record "${input.type}":`,
      (err as Error)?.message || err,
    );
    return false;
  }
}

/** Default retention window for the security trail. */
export function securityEventRetentionDays(): number {
  const parsed = parseInt(process.env.SECURITY_EVENT_RETENTION_DAYS || "", 10);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return 90;
}

/**
 * Prune events older than the retention window. Returns the number of rows
 * removed. Used by POST /api/admin/security/prune (step-up protected) and
 * documented for a scheduled invocation.
 */
export async function pruneSecurityEvents(
  retentionDays: number = securityEventRetentionDays(),
): Promise<number> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const result = await prisma.securityEvent.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });
  return result.count;
}

/**
 * Detection queries backing PHASE 17 (monitoring). These are the signals an
 * operator (or an external alerting job) can poll; they are deliberately
 * simple aggregate reads over the existing indexes.
 */
export async function getAbuseSignals(windowMinutes = 60) {
  const since = new Date(Date.now() - windowMinutes * 60 * 1000);
  const [failedLogins, blockedSignups, blockedResets, adminFailures, privilegedActivity] =
    await Promise.all([
      prisma.securityEvent.count({
        where: { type: SecurityEventType.LOGIN_FAILURE, createdAt: { gte: since } },
      }),
      prisma.securityEvent.count({
        where: { type: SecurityEventType.SIGNUP_BLOCKED, createdAt: { gte: since } },
      }),
      prisma.securityEvent.count({
        where: { type: SecurityEventType.PASSWORD_RESET_BLOCKED, createdAt: { gte: since } },
      }),
      prisma.securityEvent.count({
        where: { type: SecurityEventType.ADMIN_MFA_FAILURE, createdAt: { gte: since } },
      }),
      prisma.securityEvent.count({
        where: {
          type: {
            in: [
              SecurityEventType.ADMIN_PROVISIONED,
              SecurityEventType.ADMIN_ROLE_GRANTED,
              SecurityEventType.ADMIN_ROLE_REVOKED,
              SecurityEventType.EMAIL_CHANGE_COMPLETED,
            ],
          },
          createdAt: { gte: since },
        },
      }),
    ]);

  return {
    windowMinutes,
    failedLogins,
    blockedSignups,
    blockedResets,
    adminFailures,
    privilegedActivity,
  };
}
