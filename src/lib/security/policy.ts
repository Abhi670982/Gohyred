/**
 * policy.ts — every security rate limit in one place, with the reasoning for
 * each value.
 *
 * Rules of thumb used to pick the numbers:
 *   - A human signing up: 1 account, maybe 2 resend clicks.
 *   - A shared office / campus NAT: dozens of legitimate people behind one IP.
 *     IP budgets are therefore sized for a shared egress, and the *per-email*
 *     and *per-domain* budgets are what actually stop farming.
 *   - A legitimate user mistyping a password makes < 5 attempts; a password
 *     sprayer makes hundreds across accounts. Per-account budgets are tight,
 *     per-IP budgets are looser to tolerate NAT.
 *   - Anything that sends an email is budgeted per recipient as well as per
 *     source, because email bombing is an abuse of the RECIPIENT.
 *
 * All values are overridable through the environment so a deployment can
 * tighten or relax them without a code change (see .env.example).
 */

export interface RateLimitRule {
  /** Requests allowed inside the window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
  /** Why this number exists — kept next to the value so it stays justified. */
  reason: string;
  /** Overridable via env; name is documented in .env.example. */
  envOverride?: string;
}

export const RATE_LIMIT_RULES = {
  /** Account creation, per source IP. Sized for a shared office NAT. */
  signupIp: {
    limit: 10,
    windowMs: 60 * 60 * 1000,
    reason:
      "One person creates at most a handful of accounts per hour. 10/hour per IP tolerates a shared office or campus egress while still bounding automated farming.",
    envOverride: "RL_SIGNUP_IP",
  },
  /** Account creation, per normalized email. */
  signupEmail: {
    limit: 3,
    windowMs: 24 * 60 * 60 * 1000,
    reason:
      "Retries after a typo'd password or a failed verification are normal; 3/day per address stops repeated account creation for the same identity.",
    envOverride: "RL_SIGNUP_EMAIL",
  },
  /** Account creation, per email domain — the farming vector. */
  signupDomain: {
    limit: 25,
    windowMs: 24 * 60 * 60 * 1000,
    reason:
      "A disposable inbox service is one domain for thousands of accounts. 25 signups/day per domain bounds that without blocking a company domain.",
    envOverride: "RL_SIGNUP_DOMAIN",
  },
  /** Pre-authentication gate, per source IP. */
  authIp: {
    limit: 30,
    windowMs: 15 * 60 * 1000,
    reason: "Shared-egress tolerant budget for interactive sign-in attempts.",
    envOverride: "RL_AUTH_IP",
  },
  /** Pre-authentication gate, per normalized email. */
  authEmail: {
    limit: 10,
    windowMs: 15 * 60 * 1000,
    reason:
      "A person retyping a password a few times is normal; 10 per 15 minutes catches credential stuffing and password spraying per account.",
    envOverride: "RL_AUTH_EMAIL",
  },
  /** Reported login failures, per normalized email. */
  loginFailureEmail: {
    limit: 10,
    windowMs: 15 * 60 * 1000,
    reason: "Failed-credential budget used to escalate risk and raise alerts.",
    envOverride: "RL_LOGIN_FAILURE_EMAIL",
  },
  /** Email dispatch (verification / reset), per source IP. */
  emailDispatchIp: {
    limit: 20,
    windowMs: 60 * 60 * 1000,
    reason: "Bounds how many verification/reset emails one source can trigger per hour.",
    envOverride: "RL_EMAIL_DISPATCH_IP",
  },
  /** Email dispatch, per recipient — the anti-email-bombing control. */
  emailDispatchRecipient: {
    limit: 5,
    windowMs: 60 * 60 * 1000,
    reason:
      "A recipient should never receive more than a handful of security emails per hour regardless of source.",
    envOverride: "RL_EMAIL_DISPATCH_RECIPIENT",
  },
  /** Reset / verification CODE verification attempts, per recipient+source. */
  codeAttempt: {
    limit: 5,
    windowMs: 15 * 60 * 1000,
    reason: "6-digit codes are 10^6 space; 5 attempts per 15 minutes is negligible for a user and decisive against guessing.",
    envOverride: "RL_CODE_ATTEMPT",
  },
  /** Admin MFA verification, per admin. */
  adminMfaVerify: {
    limit: 5,
    windowMs: 10 * 60 * 1000,
    reason: "Preserves the pre-existing admin budget, now enforced in shared storage.",
    envOverride: "RL_ADMIN_MFA_VERIFY",
  },
  /** Admin MFA enrollment, per admin. */
  adminMfaSetup: {
    limit: 5,
    windowMs: 10 * 60 * 1000,
    reason: "Preserves the pre-existing admin budget, now enforced in shared storage.",
    envOverride: "RL_ADMIN_MFA_SETUP",
  },
  /** Public contact form, per source IP. */
  contactIp: {
    limit: 5,
    windowMs: 15 * 60 * 1000,
    reason: "Preserves the pre-existing contact-form budget, now enforced in shared storage.",
    envOverride: "RL_CONTACT_IP",
  },
  /** Public contact form, per source IP (longer horizon). */
  contactIpDaily: {
    limit: 20,
    windowMs: 24 * 60 * 60 * 1000,
    reason: "Second horizon so a 15-minute window cannot be defeated by spacing requests.",
    envOverride: "RL_CONTACT_IP_DAILY",
  },
  /** Join-the-team application, per email+source. */
  joinTeam: {
    limit: 3,
    windowMs: 15 * 60 * 1000,
    reason: "Preserves the pre-existing budget, now enforced in shared storage.",
    envOverride: "RL_JOIN_TEAM",
  },
  /**
   * Startup company-contact lookup, per source IP. This endpoint reveals a real
   * business address, so it is budgeted like a contact form rather than like a
   * listing read: a job seeker on a page of cards may legitimately open several
   * within a minute, but a scraper walking the corpus must not.
   */
  outreachContactsIp: {
    limit: 30,
    windowMs: 15 * 60 * 1000,
    reason:
      "One page of job cards is ~20 lookups; 30/15min per IP leaves room for browsing a few pages while stopping corpus-wide enumeration.",
    envOverride: "RL_OUTREACH_CONTACTS_IP",
  },
  /** Authenticated heavy endpoints (resume parse/upload/analyzer), per user. */
  authenticatedUser: {
    limit: 10,
    windowMs: 15 * 60 * 1000,
    reason: "Preserves the pre-existing per-user budget for AI/CPU-expensive endpoints.",
    envOverride: "RL_AUTHENTICATED_USER",
  },
  /** Job matching, per user. */
  jobMatch: {
    limit: 20,
    windowMs: 15 * 60 * 1000,
    reason: "Preserves the pre-existing per-user budget for the matching endpoint.",
    envOverride: "RL_JOB_MATCH",
  },
  /** Checkout creation, per user. */
  checkout: {
    limit: 10,
    windowMs: 15 * 60 * 1000,
    reason: "Preserves the pre-existing per-user budget for billing.",
    envOverride: "RL_CHECKOUT",
  },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitRuleName = keyof typeof RATE_LIMIT_RULES;

function parsePositiveInt(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Resolve a rule with its environment override applied. */
export function resolveRule(
  name: RateLimitRuleName,
  overrides: { limit?: number } = {},
): RateLimitRule {
  const base = RATE_LIMIT_RULES[name];
  const envValue = base.envOverride ? parsePositiveInt(process.env[base.envOverride]) : null;
  return {
    ...base,
    limit: overrides.limit ?? envValue ?? base.limit,
  };
}
