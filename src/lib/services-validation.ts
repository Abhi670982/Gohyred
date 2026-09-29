/**
 * Validation helpers for the Services CMS admin API.
 * All input from the admin UI is untrusted — validate length, format and type.
 * Mirrors the About Team validation approach (about-team-validation.ts).
 */

export const SERVICES_TITLE_MAX = 120;
export const SERVICES_DESCRIPTION_MAX = 600;
export const SERVICES_TECH_MAX = 40;
export const SERVICES_TECH_COUNT_MAX = 12;
export const SERVICES_QUOTE_MAX = 800;
export const SERVICES_NAME_MAX = 80;
export const SERVICES_ROLE_MAX = 100;
export const SERVICES_COMPANY_MAX = 100;
export const SERVICES_URL_MAX = 500;
export const SERVICES_TECHNOLOGY_LIMIT = SERVICES_TECH_COUNT_MAX;

/** Stats numbers must be small, sane integers (0 .. 1,000,000). */
export const SERVICES_STAT_MAX = 1_000_000;

const ALLOWED_URL_PROTOCOLS = ["http:", "https:"];

export interface UrlValidationResult {
  ok: boolean;
  /** Normalized URL, or null when the field is empty/absent. */
  normalized?: string | null;
  error?: string;
}

/**
 * Validates and normalizes an http(s) URL (project links, image URLs).
 * - protocol-relative "//" is upgraded to https; missing scheme gets https://
 * - blocks javascript:, data:, vbscript:, file:, etc.
 * - rejects credentials in URL (user:pass@host) — common phishing vector
 */
export function validateServicesUrl(raw: unknown): UrlValidationResult {
  if (raw === undefined || raw === null) return { ok: true, normalized: null };
  if (typeof raw !== "string") return { ok: false, error: "URL must be a string" };

  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, normalized: null }; // empty → clear the field

  if (trimmed.length > SERVICES_URL_MAX) {
    return { ok: false, error: `URL exceeds ${SERVICES_URL_MAX} characters` };
  }

  let candidate = trimmed;
  if (candidate.startsWith("//")) candidate = `https:${candidate}`;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) candidate = `https://${candidate}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: "Invalid URL format" };
  }

  if (!ALLOWED_URL_PROTOCOLS.includes(parsed.protocol)) {
    return { ok: false, error: "URL must start with http:// or https://" };
  }
  if (!parsed.hostname || !parsed.hostname.includes(".")) {
    return { ok: false, error: "URL must include a valid domain" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "URL must not contain credentials" };
  }
  return { ok: true, normalized: parsed.toString() };
}

/** Trims and length-checks a plain text field. */
export function validateServicesTextField(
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

/** Validates an admin-controlled stat number (non-negative integer). */
export function validateServicesStatNumber(
  raw: unknown,
  label: string
): { ok: true; value: number } | { ok: false; error: string } {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return { ok: false, error: `${label} must be a number` };
  }
  const value = Math.trunc(raw);
  if (value < 0) return { ok: false, error: `${label} must be 0 or greater` };
  if (value > SERVICES_STAT_MAX) {
    return { ok: false, error: `${label} exceeds the maximum of ${SERVICES_STAT_MAX}` };
  }
  return { ok: true, value };
}

/** Validates the technologies string[] (bounded count + per-tag length). */
export function validateServicesTechnologies(
  raw: unknown
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, error: "technologies must be an array of strings" };
  if (raw.length > SERVICES_TECH_COUNT_MAX) {
    return { ok: false, error: `Maximum ${SERVICES_TECH_COUNT_MAX} technology tags` };
  }
  const value: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") {
      return { ok: false, error: "Each technology tag must be a string" };
    }
    const tag = item.trim();
    if (!tag) continue;
    if (tag.length > SERVICES_TECH_MAX) {
      return { ok: false, error: `Technology tag exceeds ${SERVICES_TECH_MAX} characters` };
    }
    value.push(tag);
  }
  return { ok: true, value };
}

/** Validates sortOrder (integer, bounded to avoid absurd values). */
export function validateServicesSortOrder(
  raw: unknown
): { ok: true; value: number } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: 0 };
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return { ok: false, error: "sortOrder must be a number" };
  }
  const value = Math.trunc(raw);
  if (value < 0 || value > 1_000_000) {
    return { ok: false, error: "sortOrder must be between 0 and 1,000,000" };
  }
  return { ok: true, value };
}

/* ── Image upload constants (project screenshots / avatars) ──────────────── */

export const SERVICES_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const SERVICES_IMAGE_MAX_BYTES = 5 * 1024 * 1024; // 5MB
