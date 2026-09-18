/**
 * Validation helpers for the About Team CMS API.
 * All input from the admin UI is untrusted — validate length, format and type.
 */

export const TEAM_NAME_MAX = 80;
export const TEAM_ROLE_MAX = 100;
export const TEAM_DESCRIPTION_MAX = 500;
export const TEAM_BADGE_MAX = 40;
export const TEAM_URL_MAX = 500;

export type SafeUrlKind = "http" | "mailto";

const ALLOWED_PROTOCOLS: Record<SafeUrlKind, string[]> = {
  // Only http(s) web links; block javascript:, data:, vbscript:, file:, etc.
  http: ["http:", "https:"],
  // mailto: for contact email links
  mailto: ["mailto:"],
};

export interface UrlValidationResult {
  ok: boolean;
  /** Normalized URL, or null when the field is empty/absent. */
  normalized?: string | null;
  error?: string;
}

/**
 * Validates and normalizes a social/contact URL.
 * - http(s) URLs: protocol-relative "//" is upgraded to https, missing scheme
 *   gets https:// prefixed (admin convenience for "linkedin.com/in/foo").
 * - mailto: only accepted as a bare address or full mailto link.
 * Returns the normalized URL, or an error message.
 */
export function validateTeamUrl(raw: unknown, kind: SafeUrlKind): UrlValidationResult {
  if (raw === undefined || raw === null) return { ok: true, normalized: null };
  if (typeof raw !== "string") return { ok: false, error: "URL must be a string" };

  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, normalized: null }; // empty → clear the field

  if (trimmed.length > TEAM_URL_MAX) {
    return { ok: false, error: `URL exceeds ${TEAM_URL_MAX} characters` };
  }

  if (kind === "http") {
    let candidate = trimmed;
    if (candidate.startsWith("//")) candidate = `https:${candidate}`;
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) candidate = `https://${candidate}`;

    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      return { ok: false, error: "Invalid URL format" };
    }

    if (!ALLOWED_PROTOCOLS.http.includes(parsed.protocol)) {
      return { ok: false, error: "URL must start with http:// or https://" };
    }
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      return { ok: false, error: "URL must include a valid domain" };
    }
    // Reject credentials in URL (user:pass@host) — common phishing vector
    if (parsed.username || parsed.password) {
      return { ok: false, error: "URL must not contain credentials" };
    }
    return { ok: true, normalized: parsed.toString() };
  }

  // mailto
  const address = trimmed.startsWith("mailto:")
    ? trimmed.slice("mailto:".length)
    : trimmed;
  // Simple RFC-ish email check; the link itself is still scheme-restricted to mailto:
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
    return { ok: false, error: "Invalid email address" };
  }
  return { ok: true, normalized: `mailto:${address}` };
}

/** Trims and length-checks a plain text field. */
export function validateTeamTextField(
  raw: unknown,
  label: string,
  max: number,
  required: boolean
): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    if (required) return { ok: false, error: `${label} is required` };
    return { ok: true, value: "" };
  }
  if (typeof raw !== "string") return { ok: false, error: `${label} must be a string` };
  const value = raw.trim();
  if (required && !value) return { ok: false, error: `${label} is required` };
  if (value.length > max) {
    return { ok: false, error: `${label} exceeds ${max} characters` };
  }
  return { ok: true, value };
}

/**
 * Optional short badge (e.g. "Founder"). Empty string means no badge.
 */
export function validateTeamBadge(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: "" };
  if (typeof raw !== "string") return { ok: false, error: "Badge must be a string" };
  const value = raw.trim();
  if (value.length > TEAM_BADGE_MAX) {
    return { ok: false, error: `Badge exceeds ${TEAM_BADGE_MAX} characters` };
  }
  return { ok: true, value };
}

/** Image upload constraints shared with the photo upload route. */
export const TEAM_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const TEAM_PHOTO_MAX_BYTES = 5 * 1024 * 1024; // 5 MB — matches promotions upload route
