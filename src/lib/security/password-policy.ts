/**
 * password-policy.ts — ONE authoritative application-side password policy.
 *
 * Clerk remains the hashing/authentication authority; this module exists so
 * that every GoHyred-controlled credential-setting path applies the SAME rule,
 * and so the reset path is never weaker than the signup path (the audit found
 * signup enforced 5 client-side character classes while reset accepted any
 * 8-character string).
 *
 * Policy (NIST SP 800-63B aligned):
 *   - minimum 12 characters
 *   - maximum 128 characters (also bounds bcrypt/argon2 input work and DoS)
 *   - NO arbitrary composition rules (upper/lower/digit/special): modern
 *     guidance is that length plus blocklist beats composition rules, and
 *     composition rules push users toward predictable patterns.
 *   - a compact blocklist of the most common / compromised passwords
 *   - breached-password detection is delegated to Clerk
 *     (`form_password_pwned`), whose verdict is surfaced by
 *     `passwordPolicyMessage`; the app never stores or transmits the password.
 *
 * Never log, hash or persist a password here — validation is pure.
 */

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

export type PasswordRejectionCode =
  | "EMPTY"
  | "TOO_SHORT"
  | "TOO_LONG"
  | "BLOCKLISTED"
  | "REPEATED"
  | "SEQUENTIAL";

export type PasswordPolicyResult =
  | { ok: true }
  | { ok: false; code: PasswordRejectionCode; message: string };

/**
 * Compact blocklist: the passwords that dominate credential-stuffing lists.
 * Kept small and fast on purpose — a full dictionary would belong in the
 * identity provider (Clerk's breach/attack protection), not in a web request
 * path. Extend only with high-signal entries.
 */
const BLOCKLIST = new Set([
  "123456",
  "123456789",
  "1234567890",
  "12345678",
  "password",
  "password1",
  "password123",
  "password1234",
  "qwerty",
  "qwerty123",
  "qwertyuiop",
  "1q2w3e4r",
  "1q2w3e4r5t",
  "letmein",
  "welcome",
  "welcome1",
  "admin",
  "admin123",
  "administrator",
  "iloveyou",
  "monkey",
  "dragon",
  "abc123",
  "abc1234",
  "football",
  "baseball",
  "sunshine",
  "princess",
  "trustno1",
  "starwars",
  "whatever",
  "passw0rd",
  "zaq1xsw2",
  "qazwsx",
  "asdfgh",
  "asdfghjkl",
  "changeme",
  "secret",
  "secret123",
  "google",
  "facebook",
  "instagram",
  "master",
  "shadow",
  "superman",
  "batman",
  "jennifer",
  "jordan",
  "michael",
  "jessica",
  "charlie",
  "thomas",
  "daniel",
  "ashley",
  "andrew",
  "joshua",
  "computer",
  "internet",
  "samsung",
  "linkedin",
  "gohyred",
  "gmail",
]);

const REPEATED_ONLY_RE = /^(.)\1+$/;
const SEQUENTIAL_DESC = /(0123|1234|2345|3456|4567|5678|6789|9876|7654|5432|4321|3210|abcd|dcba|qwer|rewq)/i;

/** Pure validation — never throws, never logs the value. */
export function validatePasswordPolicy(
  password: unknown,
): PasswordPolicyResult {
  if (typeof password !== "string" || password.length === 0) {
    return { ok: false, code: "EMPTY", message: "Password is required." };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return {
      ok: false,
      code: "TOO_LONG",
      message: `Password must be at most ${MAX_PASSWORD_LENGTH} characters.`,
    };
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      code: "TOO_SHORT",
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }

  const lowered = password.toLowerCase();
  if (BLOCKLIST.has(lowered)) {
    return {
      ok: false,
      code: "BLOCKLISTED",
      message: "This password is too common. Please choose a different one.",
    };
  }
  // Underscore-stripped comparison defeats trivial "Pass_word" padding.
  const compact = lowered.replace(/[^a-z0-9]/g, "");
  if (compact.length >= 4 && BLOCKLIST.has(compact)) {
    return {
      ok: false,
      code: "BLOCKLISTED",
      message: "This password is too common. Please choose a different one.",
    };
  }
  if (REPEATED_ONLY_RE.test(password)) {
    return {
      ok: false,
      code: "REPEATED",
      message: "Password must not be a single repeated character.",
    };
  }
  if (password.length <= MAX_PASSWORD_LENGTH && SEQUENTIAL_DESC.test(lowered)) {
    return {
      ok: false,
      code: "SEQUENTIAL",
      message: "Password must not contain long character sequences.",
    };
  }
  return { ok: true };
}

/** User-facing requirements list for the UI (no composition rules). */
export function passwordRequirements(): Array<{ label: string; test: (p: string) => boolean }> {
  return [
    {
      label: `At least ${MIN_PASSWORD_LENGTH} characters`,
      test: (p) => p.length >= MIN_PASSWORD_LENGTH && p.length <= MAX_PASSWORD_LENGTH,
    },
    { label: "Not a commonly used password", test: (p) => validatePasswordPolicy(p).ok },
  ];
}

/**
 * Enumeration-safe, user-facing message for a Clerk password error code.
 * The app never renders raw provider text for credential failures.
 */
export function passwordPolicyMessage(rawCode?: string | null, rawMessage?: string | null): string {
  const code = (rawCode || "").toLowerCase();
  const message = (rawMessage || "").toLowerCase();
  if (code.includes("pwned") || message.includes("breach") || message.includes("compromised")) {
    return "This password has appeared in a known data breach. Please choose a different one.";
  }
  if (code.includes("password_too_short") || message.includes("too short")) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (code.includes("password_too_long") || message.includes("too long")) {
    return `Password must be at most ${MAX_PASSWORD_LENGTH} characters.`;
  }
  return "Unable to complete the request with this password. Please choose a different one.";
}
