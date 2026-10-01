/**
 * Domain / address normalization and the business-domain admission rules.
 *
 * Everything a provider returns passes through here before it can reach the
 * database. The rules are deliberately strict: the cost of admitting a personal
 * or third-party address as "outreach eligible" (delivering mail to strangers)
 * is much higher than the cost of discarding a good candidate.
 *
 * Pure module — no I/O, no Prisma. Directly unit-tested.
 */

import { isDisposableDomain } from "@/lib/security/disposable-domains";
import {
  GENERIC_LOCAL_PARTS,
  NON_ROUTABLE_DOMAINS,
  PERSONAL_EMAIL_DOMAINS,
  REVERIFIABLE_STATUSES,
  TERMINAL_STATUSES,
  TIER1_TITLE_PATTERNS,
  TIER2_TITLE_PATTERNS,
  TIER3_ROLE_LOCAL_PARTS,
  VERIFIED_ELIGIBLE_STATUSES,
  type RoleCategory,
  type VerificationStatus,
} from "./constants";

/** Conservative syntactic shape. Length limits per RFC 5321 §4.5.3.1. */
const EMAIL_SHAPE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/** Leading/trailing dots and consecutive dots are never legal in a local part. */
const MALFORMED_LOCAL_PART = /^\.|\.$|\.\./;

/** Max lengths; beyond these an address is malformed regardless of shape. */
const MAX_EMAIL_LENGTH = 254;
const MAX_LOCAL_LENGTH = 64;

export interface NormalizedEmail {
  email: string;
  normalizedEmail: string;
  localPart: string;
  domain: string;
}

export type DomainAdmissionVerdict =
  | { accepted: true }
  | { accepted: false; reason: string; category: DomainRejectionCategory };

export type DomainRejectionCategory =
  | "malformed"
  | "invalid_syntax"
  | "not_business_domain"
  | "foreign_domain"
  | "personal_provider"
  | "disposable"
  | "non_routable"
  | "placeholder";

/**
 * Known filler local-parts that providers return instead of an address.
 *
 * Apollo is the important case: an un-unlocked match returns the literal
 * `email_not_unlocked@<company-domain>` with `email_status: "unavailable"`.
 * It passes every syntactic and domain check, so unless it is rejected HERE it
 * can reach the database from any provider path. Individual adapters also reject
 * it; this is the backstop that makes the rule independent of adapter code.
 */
const PLACEHOLDER_LOCAL_PARTS: ReadonlySet<string> = new Set([
  "email_not_unlocked",
  "youremail",
  "your_email",
  "your-email",
  "email",
  "first",
  "firstname",
  "lastname",
  "name",
  "user",
  "username",
  "unknown",
  "test",
  "example",
  "na",
]);

/**
 * Unicode-normalize, trim, lowercase, and validate an address.
 *
 * Returns null for anything malformed. Never throws, never returns a partially
 * valid address — a provider cannot smuggle a value past this by padding it.
 */
export function normalizeEmailAddress(raw: unknown): NormalizedEmail | null {
  if (typeof raw !== "string") return null;

  // Strip control characters and zero-width joiners that scrapers inject, then
  // NFKC-fold fullwidth/unicode variants (ｊｏｈｎ -> john).
  let value = raw.normalize("NFKC").replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF]/g, "").trim();

  // Providers sometimes emit "Name <a@b.com>"; keep the address, drop the label.
  const angled = value.match(/<([^>]+)>/);
  if (angled) value = angled[1].trim();

  value = value.toLowerCase();
  if (!value) return null;
  if (value.length > MAX_EMAIL_LENGTH) return null;

  const atIndex = value.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === value.length - 1) return null;

  const localPart = value.slice(0, atIndex);
  const domain = value.slice(atIndex + 1);

  if (localPart.length > MAX_LOCAL_LENGTH) return null;
  if (MALFORMED_LOCAL_PART.test(localPart)) return null;
  if (!EMAIL_SHAPE.test(value)) return null;

  const normalizedDomain = normalizeHost(domain);
  if (!normalizedDomain) return null;

  return {
    email: value,
    normalizedEmail: `${localPart}@${normalizedDomain}`,
    localPart,
    domain: normalizedDomain,
  };
}

/**
 * Canonicalize a hostname: lowercase, strip a trailing root dot, strip `www.`
 * so `www.acme.com` and `acme.com` are one domain.
 */
export function normalizeHost(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let host = raw.normalize("NFKC").trim().toLowerCase();
  if (!host) return null;

  // Strip scheme if a URL was passed in.
  host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  host = host.split("/")[0].split("?")[0].split("#")[0];
  host = host.replace(/:\d+$/, "");
  host = host.replace(/\.$/, "");
  if (host.startsWith("www.")) host = host.slice(4);
  if (!host || !host.includes(".")) return null;
  if (host.length > 253) return null;
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(host)) return null;

  return host;
}

/** Registrable-ish comparison: does `candidate` sit at/below `companyDomain`? */
export function isSameBusinessDomain(candidate: string, companyDomain: string): boolean {
  const a = normalizeHost(candidate);
  const b = normalizeHost(companyDomain);
  if (!a || !b) return false;
  return a === b || a.endsWith(`.${b}`);
}

/**
 * Decide whether an address may be stored for `companyDomain`.
 *
 * This is the "BBOT output filtering" gate. It does NOT decide outreach
 * eligibility — that additionally requires a verification status. A rejected
 * address is never written; it is counted as `domain_rejected` so operators can
 * see the filter working.
 */
export function admitEmailForDomain(rawEmail: unknown, companyDomain: string): DomainAdmissionVerdict {
  const normalized = normalizeEmailAddress(rawEmail);
  if (!normalized) {
    return { accepted: false, reason: "malformed or non-string email address", category: "malformed" };
  }

  const target = normalizeHost(companyDomain);
  if (!target) {
    return { accepted: false, reason: "company domain is unresolvable", category: "invalid_syntax" };
  }

  // Reject provider filler BEFORE the domain check. An Apollo "unavailable"
  // match returns `email_not_unlocked@acme.io`, which is syntactically valid and
  // on the company's own domain — it would sail through every other gate.
  const bareLocal = normalized.localPart.split("+")[0];
  if (
    normalized.localPart.includes("*") ||
    PLACEHOLDER_LOCAL_PARTS.has(bareLocal) ||
    PLACEHOLDER_LOCAL_PARTS.has(bareLocal.replace(/[._-]/g, ""))
  ) {
    return {
      accepted: false,
      reason: `provider placeholder local-part (${normalized.localPart})`,
      category: "placeholder",
    };
  }

  // The core rule: the address must live on the company's own domain (or a
  // subdomain of it). This rejects john@gmail.com and person@otherco.com alike.
  if (!isSameBusinessDomain(normalized.domain, target)) {
    return {
      accepted: false,
      reason: `domain ${normalized.domain} is not ${target} or a subdomain of it`,
      category: "foreign_domain",
    };
  }

  if (PERSONAL_EMAIL_DOMAINS.has(normalized.domain)) {
    return { accepted: false, reason: `personal mailbox provider (${normalized.domain})`, category: "personal_provider" };
  }

  if (NON_ROUTABLE_DOMAINS.has(normalized.domain)) {
    return { accepted: false, reason: `non-routable / platform domain (${normalized.domain})`, category: "non_routable" };
  }

  // Reuses the app's curated disposable list so signup screening and outreach
  // screening cannot drift apart.
  if (isDisposableDomain(normalized.domain)) {
    return { accepted: false, reason: `disposable domain (${normalized.domain})`, category: "disposable" };
  }

  return { accepted: true };
}

/** Tier 3 role inbox vs generic inbox, decided purely by the local part. */
export function classifyEmailLocalPart(localPart: string): {
  isRoleEmail: boolean;
  isGenericInbox: boolean;
} {
  const bare = localPart.split("+")[0].replace(/[._-]/g, "");
  const isRole = TIER3_ROLE_LOCAL_PARTS.some((part) => bare === part);
  const isGeneric = GENERIC_LOCAL_PARTS.some((part) => bare === part);
  // A local part can be both only if the lists overlap; they do not, so role wins.
  return { isRoleEmail: isRole, isGenericInbox: !isRole && isGeneric };
}

/** Map a job title to the outreach role tier. */
export function classifyRoleCategory(title: string | null | undefined): RoleCategory {
  if (!title || typeof title !== "string") return "UNKNOWN";
  const value = title.trim();
  if (!value) return "UNKNOWN";

  for (const pattern of TIER1_TITLE_PATTERNS) {
    if (pattern.test(value)) return "TIER1_EXECUTIVE";
  }
  for (const pattern of TIER2_TITLE_PATTERNS) {
    if (pattern.test(value)) return "TIER2_HIRING";
  }
  return "UNKNOWN";
}

export interface EligibilityInput {
  verificationStatus: VerificationStatus;
  isRoleEmail: boolean;
  isGenericInbox: boolean;
  isSuppressed: boolean;
  /** Present and in the future, or the verification has lapsed. */
  verificationExpiresAt?: Date | null;
  now?: Date;
}

/**
 * The single authority on whether an address may be shown as outreach eligible.
 *
 * Rules, in order:
 *  1. Suppressed → never. Terminal, regardless of anything else.
 *  2. Terminal status (INVALID / BOUNCED) → never.
 *  3. Status must be VERIFIED. CATCH_ALL, UNKNOWN, and pattern-derived
 *     addresses all fail here by construction — we do not infer verification
 *     from an expired date or a provider's optimism.
 *  4. Verification must not have lapsed.
 *  5. Generic inboxes (info@, support@, …) may be *stored* but must never be the
 *     primary human outreach contact, so they are excluded outright.
 */
export function computeIsOutreachEligible(input: EligibilityInput): boolean {
  const now = input.now ?? new Date();

  if (input.isSuppressed) return false;
  if (TERMINAL_STATUSES.has(input.verificationStatus)) return false;
  if (!VERIFIED_ELIGIBLE_STATUSES.has(input.verificationStatus)) return false;
  if (input.isGenericInbox) return false;
  if (input.verificationExpiresAt && input.verificationExpiresAt.getTime() <= now.getTime()) return false;

  return true;
}

/** Whether a non-terminal address is worth re-verifying on the next run. */
export function isReverifiable(status: VerificationStatus): boolean {
  return REVERIFIABLE_STATUSES.has(status);
}

/**
 * Split a personal name into first/last without a name dictionary.
 * Handles single names, "Last, First", and multi-token names conservatively.
 */
export function splitFullName(fullName: string | null | undefined): { firstName: string | null; lastName: string | null } {
  if (!fullName || typeof fullName !== "string") return { firstName: null, lastName: null };
  const value = fullName.trim().replace(/\s+/g, " ");
  if (!value) return { firstName: null, lastName: null };

  if (value.includes(",")) {
    const [last, first] = value.split(",", 2).map((part) => part.trim());
    return { firstName: first || null, lastName: last || null };
  }

  const tokens = value.split(" ").filter(Boolean);
  if (tokens.length === 1) return { firstName: tokens[0], lastName: null };
  return { firstName: tokens[0], lastName: tokens[tokens.length - 1] };
}

/**
 * Deterministic company-name key used as the EXACT join from `Job.company`
 * to `Startup.outreachName` for the listing-page availability read.
 *
 * Deliberately simpler and stricter than Startup Radar's fuzzy
 * `normalizeCompanyName`: a fuzzy match on a hot listing path would both cost a
 * scan and risk attaching one company's email to another's job card.
 *
 * The matching SQL expression lives in the migration's backfill UPDATE — keep
 * the two in sync.
 */
export function normalizeOutreachCompanyName(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const lowered = raw.normalize("NFKC").toLowerCase().trim();
  if (!lowered) return null;
  const collapsed = lowered.replace(/[^a-z0-9]+/g, " ").trim();
  if (!collapsed) return null;
  return collapsed.length > 120 ? null : collapsed;
}