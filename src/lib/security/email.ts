/**
 * email.ts — the single canonical email implementation for GoHyred.
 *
 * There is exactly ONE normalization function in the codebase
 * (`normalizeEmail`) and every identity comparison and every identity write
 * MUST go through it. This is what makes `users.emailNormalized` a real
 * identity invariant instead of a convention.
 *
 * Normalization rules (deliberately conservative — no provider-specific
 * rewriting such as Gmail plus-address stripping, which is not provably safe):
 *   1. trim surrounding whitespace
 *   2. strip a single layer of surrounding ASCII quotes is NOT done (quoted
 *      addresses are invalid input and are rejected instead)
 *   3. lowercase the whole address (the domain part is case-insensitive by
 *      RFC 5321; for the local part we choose canonical lowercasing so that
 *      `A@x.com` and `a@x.com` are one identity)
 *   4. reject anything that is not a syntactically valid dot-atom local part
 *      and a valid dotted domain
 *   5. enforce the 254-character RFC 5321 maximum and a 64-character local part
 *
 * Control characters (CR/LF/NUL), header-injection attempts, whitespace inside
 * the address, consecutive dots, and leading/trailing dots in the local part
 * are rejected outright: they are never "cleaned up", because silently
 * rewriting attacker input is how normalization bugs become bypasses.
 */

export const MAX_EMAIL_LENGTH = 254;
export const MAX_LOCAL_PART_LENGTH = 64;

export type EmailRejectionCode =
  | "EMPTY"
  | "TOO_LONG"
  | "LOCAL_PART_TOO_LONG"
  | "CONTAINS_CONTROL_CHARACTERS"
  | "CONTAINS_WHITESPACE"
  | "TOO_MANY_AT"
  | "MISSING_AT"
  | "INVALID_LOCAL_PART"
  | "INVALID_DOMAIN"
  | "DOMAIN_TOO_LONG";

export type EmailValidationResult =
  | { ok: true; email: string; localPart: string; domain: string }
  | { ok: false; code: EmailRejectionCode; message: string };

/** Conservative local-part shape: dot-atom, no leading/trailing/consecutive dots. */
const LOCAL_PART_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN_LABEL_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;
const WHITESPACE_RE = /\s/;

function reject(code: EmailRejectionCode, message: string): EmailValidationResult {
  return { ok: false, code, message };
}

/**
 * Validate + normalize an email address. Returns the canonical form or a
 * machine-readable rejection code. Never throws.
 */
export function normalizeEmail(raw: unknown): EmailValidationResult {
  if (typeof raw !== "string") {
    return reject("EMPTY", "An email address is required.");
  }

  if (CONTROL_CHARS_RE.test(raw)) {
    return reject("CONTAINS_CONTROL_CHARACTERS", "Email address contains invalid characters.");
  }
  if (WHITESPACE_RE.test(raw)) {
    return reject("CONTAINS_WHITESPACE", "Email address contains invalid characters.");
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return reject("EMPTY", "An email address is required.");
  }
  if (trimmed.length > MAX_EMAIL_LENGTH) {
    return reject("TOO_LONG", "Email address is too long.");
  }

  const atCount = (trimmed.match(/@/g) || []).length;
  if (atCount === 0) {
    return reject("MISSING_AT", "Enter a valid email address.");
  }
  if (atCount > 1) {
    return reject("TOO_MANY_AT", "Enter a valid email address.");
  }

  const atIndex = trimmed.indexOf("@");
  const localPart = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1).toLowerCase();

  if (localPart.length === 0 || localPart.length > MAX_LOCAL_PART_LENGTH) {
    return reject("LOCAL_PART_TOO_LONG", "Enter a valid email address.");
  }
  if (!LOCAL_PART_RE.test(localPart)) {
    return reject("INVALID_LOCAL_PART", "Enter a valid email address.");
  }
  if (domain.length === 0 || domain.length > 253) {
    return reject("DOMAIN_TOO_LONG", "Enter a valid email address.");
  }
  // A bare domain such as `user@localhost` is not acceptable for a public
  // signup surface (it would be an unowned, unresolvable identity).
  if (domain.includes("..") || domain.startsWith(".") || domain.endsWith(".")) {
    return reject("INVALID_DOMAIN", "Enter a valid email address.");
  }
  const labels = domain.split(".");
  if (labels.length < 2) {
    return reject("INVALID_DOMAIN", "Enter a valid email address.");
  }
  for (const label of labels) {
    if (label.length === 0 || label.length > 63 || !DOMAIN_LABEL_RE.test(label)) {
      return reject("INVALID_DOMAIN", "Enter a valid email address.");
    }
  }
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,63}$/.test(tld)) {
    return reject("INVALID_DOMAIN", "Enter a valid email address.");
  }

  return {
    ok: true,
    email: `${localPart.toLowerCase()}@${domain}`,
    localPart: localPart.toLowerCase(),
    domain,
  };
}

/** Convenience: canonical form or `null` when the input is not a valid email. */
export function canonicalEmailOrNull(raw: unknown): string | null {
  const result = normalizeEmail(raw);
  return result.ok ? result.email : null;
}

/** Canonical domain for an address, or `null`. */
export function emailDomainOf(raw: unknown): string | null {
  const result = normalizeEmail(raw);
  return result.ok ? result.domain : null;
}

/**
 * SHA-256 hex of a normalized identifier. Used for rate-limit keys, security
 * event correlation and abuse lookups so raw emails/IPs are never used as
 * datastore keys or written to the security table in the clear.
 */
export function hashIdentifier(value: string): string {
  // Imported lazily-statically: crypto is a Node builtin and always available
  // in the server runtime; keeping it a top-level import keeps this sync.
    const crypto = require("crypto") as typeof import("crypto");
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Stable, privacy-preserving key for an email-address based limiter.
 *
 * Canonicalizes first: an un-canonicalized key would let `User@x.com` and
 * `user@x.com` — the same mailbox to the identity provider — hold separate
 * budgets, which is exactly the kind of cheap bypass a limiter must not have.
 */
export function emailRateLimitKey(email: string): string {
  const canonical = canonicalEmailOrNull(email) ?? email.trim().toLowerCase();
  return `em:${hashIdentifier(canonical)}`;
}

/** Stable, privacy-preserving key for an IP-based limiter. */
export function ipRateLimitKey(ip: string): string {
  return `ip:${hashIdentifier(ip)}`;
}

/** Stable, privacy-preserving key for any other subject (user id, session id). */
export function subjectRateLimitKey(value: string): string {
  return `id:${hashIdentifier(value)}`;
}

/**
 * Masked form for logs: `a***@example.com`. Enough to correlate in a log line,
 * not enough to harvest addresses from log aggregation.
 */
export function maskEmailForLog(email: string | null | undefined): string {
  if (!email) return "[none]";
  const canonical = canonicalEmailOrNull(email);
  if (!canonical) return "[invalid]";
  const at = canonical.indexOf("@");
  const local = canonical.slice(0, at);
  const domain = canonical.slice(at);
  const head = local.slice(0, 1);
  return `${head}***${domain}`;
}

/** Masked form for IP addresses in console output (`203.0.113.42` → `203.0.113.0/24`). */
export function maskIpForLog(ip: string | null | undefined): string {
  if (!ip || ip === "unknown") return "[unknown]";
  if (ip.includes(":")) {
    // IPv6 — keep only the first two groups.
    const parts = ip.split(":");
    return `${parts[0]}:${parts[1] || "0"}::/32`;
  }
  const octets = ip.split(".");
  if (octets.length !== 4) return "[unknown]";
  return `${octets[0]}.${octets[1]}.${octets[2]}.0/24`;
}
