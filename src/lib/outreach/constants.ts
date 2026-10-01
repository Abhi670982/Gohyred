/**
 * Shared vocabulary for the startup outreach / email-intelligence pipeline.
 *
 * This module is deliberately dependency-free (no Prisma, no fetch) so the
 * filtering rules that decide whether an address may ever be used for outreach
 * can be unit-tested in isolation and reused by every provider adapter.
 */

/** Mirrors `EmailProvider` in prisma/schema.prisma. */
export type ProviderName = "BBOT" | "OPENENRICH" | "APOLLO" | "PROSPEO" | "PATTERN" | "NONE";

/** Mirrors `EmailVerificationStatus` in prisma/schema.prisma. */
export type VerificationStatus =
  | "DISCOVERED"
  | "PUBLICLY_FOUND"
  | "PATTERN_DERIVED"
  | "VERIFIED"
  | "RISKY"
  | "CATCH_ALL"
  | "UNKNOWN"
  | "INVALID"
  | "BOUNCED"
  | "SUPPRESSED";

/** Mirrors `EmailVerificationMethod` in prisma/schema.prisma. */
export type VerificationMethod =
  | "BBOT_PUBLIC_SOURCE"
  | "OPENENRICH_MX"
  | "OPENENRICH_SMTP"
  | "OPENENRICH_PATTERN"
  | "APOLLO"
  | "PROSPEO"
  | "MANUAL"
  | "NONE";

/** Mirrors `ContactRoleCategory` in prisma/schema.prisma. */
export type RoleCategory = "TIER1_EXECUTIVE" | "TIER2_HIRING" | "TIER3_ROLE_INBOX" | "GENERIC" | "UNKNOWN";

/** Mirrors `EmailEnrichmentStatus` in prisma/schema.prisma. */
export type EnrichmentStatus =
  | "PENDING"
  | "RUNNING"
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED"
  | "RETRY_SCHEDULED"
  | "SKIPPED";

export const PROVIDER_ORDER: readonly Exclude<ProviderName, "NONE">[] = ["BBOT", "OPENENRICH", "APOLLO", "PROSPEO"] as const;

/**
 * STEP 0 of the waterfall: how long a VERIFIED address stays authoritative.
 * After this the address stops being outreach-eligible until a provider
 * re-verifies it, so `is_outreach_eligible` cannot silently outlive reality.
 */
export const VERIFICATION_TTL_DAYS = 90;
export const VERIFICATION_TTL_MS = VERIFICATION_TTL_DAYS * 24 * 60 * 60 * 1000;

/** How long a successful COMPLETED run suppresses re-enqueues for the company. */
export const COMPLETED_COOLDOWN_DAYS = 30;
export const COMPLETED_COOLDOWN_MS = COMPLETED_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

/** Backoff between retries of the same company. Attempt-indexed. */
export const RETRY_BACKOFF_HOURS = [6, 24, 72, 168] as const;
export const MAX_ATTEMPTS = 4;

/** A company that yields nothing usable stops being retried for a while. */
export const EXHAUSTED_COOLDOWN_DAYS = 14;

/** Per-provider wall-clock budget. A slow provider must never hang the worker. */
export const PROVIDER_TIMEOUT_MS: Record<Exclude<ProviderName, "NONE">, number> = {
  BBOT: 8 * 60 * 1000,
  OPENENRICH: 3 * 60 * 1000,
  APOLLO: 20_000,
  PROSPEO: 20_000,
  PATTERN: 5_000,
};

/** Upper bound on addresses carried forward from one domain scan. */
export const MAX_EMAILS_PER_COMPANY = 50;
/** Upper bound on Apollo/Prospeo lookups per company run. */
export const MAX_PAID_FALLBACK_LOOKUPS = 10;

export const TIER1_TITLE_PATTERNS: readonly RegExp[] = [
  /\b(founder|co[-\s]?founder)\b/i,
  /\b(ceo|chief executive officer)\b/i,
  /\bmanaging director\b/i,
  /\b(owner|proprietor|partner)\b/i,
];

export const TIER2_TITLE_PATTERNS: readonly RegExp[] = [
  /\b(head|chief|vp|vice president|director|lead|manager)\b[^.]{0,40}\b(people|talent|recruit|human resources|hiring|hr)\b/i,
  /\b(talent acquisition|ta)\b/i,
  /\b(recruit(er|ing|ment)?)\b/i,
  /\b(human resources|\bhr\b)\b/i,
  /\b(people ops|people operations|people team)\b/i,
  /\b(hiring manager)\b/i,
];

/**
 * Tier 3 role inboxes. These ARE legitimate outreach targets for a job seeker —
 * they are the correct destination when no named person is reachable.
 */
export const TIER3_ROLE_LOCAL_PARTS: readonly string[] = [
  "careers",
  "job",
  "jobs",
  "hiring",
  "hr",
  "recruiting",
  "recruitment",
  "talent",
  "people",
  "joinus",
  "join",
  "workwithus",
];

/**
 * Generic inboxes. Stored for completeness but NEVER the primary human outreach
 * target — see `isOutreachEligible`.
 */
export const GENERIC_LOCAL_PARTS: readonly string[] = [
  "info",
  "support",
  "hello",
  "contact",
  "contactus",
  "enquiry",
  "enquiries",
  "inquiry",
  "inquiries",
  "sales",
  "marketing",
  "billing",
  "accounts",
  "office",
  "admin",
  "mail",
  "noc",
  "help",
];

/** Consumer mailbox providers — never an automatic outreach target. */
export const PERSONAL_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.in",
  "ymail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "aol.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "protonmail.com",
  "proton.me",
  "pm.me",
  "gmx.com",
  "gmx.de",
  "mail.com",
  "zoho.com",
  "yandex.com",
  "yandex.ru",
  "inbox.com",
  "rediffmail.com",
  "qq.com",
  "163.com",
  "126.com",
]);

/** Bare RFC1918 / non-routable / example hosts that must never be accepted. */
export const NON_ROUTABLE_DOMAINS: ReadonlySet<string> = new Set([
  "example.com",
  "example.org",
  "example.net",
  "example.edu",
  "localhost",
  "test",
  "invalid",
  "local",
  "sentry.io",
  "wixpress.com",
  "wordpress.com",
  "blogspot.com",
  "github.io",
  "gitlab.io",
  "netlify.app",
  "vercel.app",
  "herokuapp.com",
  "pages.dev",
  "workers.dev",
  "glitch.me",
  "replit.dev",
  "codepen.io",
  "stackoverflow.com",
  "schema.org",
  "w3.org",
  "wikipedia.org",
  "youtube.com",
  "facebook.com",
  "twitter.com",
  "x.com",
  "linkedin.com",
  "instagram.com",
  "pinterest.com",
  "tiktok.com",
  "reddit.com",
  "medium.com",
  "quora.com",
  "crunchbase.com",
  "zoominfo.com",
  "apollo.io",
  "signalhire.com",
  "rocketreach.co",
  "leadiq.com",
  "lusha.com",
  "seamless.ai",
  "clearbit.com",
]);

/**
 * Verification statuses that may be promoted to VERIFIED.
 *
 * Note what is absent, and why:
 *  - CATCH_ALL  -> a catch-all accepts every address, so SMTP success proves
 *                  nothing about this mailbox.
 *  - UNKNOWN    -> the honest answer when SMTP is blocked/timed out/refused.
 *                  Promoting it would fabricate a verification claim.
 *  - DISCOVERED / PUBLICLY_FOUND / PATTERN_DERIVED -> discovery evidence only.
 *  - RISKY / INVALID / BOUNCED / SUPPRESSED -> never outreach targets.
 */
export const VERIFIED_ELIGIBLE_STATUSES: ReadonlySet<VerificationStatus> = new Set<VerificationStatus>(["VERIFIED"]);

/**
 * Statuses that may still become outreach-eligible after a verification pass.
 */
export const REVERIFIABLE_STATUSES: ReadonlySet<VerificationStatus> = new Set<VerificationStatus>([
  "DISCOVERED",
  "PUBLICLY_FOUND",
  "PATTERN_DERIVED",
  "UNKNOWN",
  "RISKY",
  "CATCH_ALL",
]);

/** Statuses that are permanently dead and should not be retried. */
export const TERMINAL_STATUSES: ReadonlySet<VerificationStatus> = new Set<VerificationStatus>([
  "INVALID",
  "BOUNCED",
  "SUPPRESSED",
]);

/** Human-readable label for the outreach UI, per role tier. */
export const ROLE_CATEGORY_LABELS: Readonly<Record<RoleCategory, string>> = {
  TIER1_EXECUTIVE: "Founder / Leadership",
  TIER2_HIRING: "Hiring & People",
  TIER3_ROLE_INBOX: "Company inbox",
  GENERIC: "General inbox",
  UNKNOWN: "Contact",
};

/** Sort weight so the UI always offers the most relevant contact first. */
export const ROLE_CATEGORY_WEIGHT: Readonly<Record<RoleCategory, number>> = {
  TIER1_EXECUTIVE: 1,
  TIER2_HIRING: 2,
  TIER3_ROLE_INBOX: 3,
  UNKNOWN: 4,
  GENERIC: 5,
};