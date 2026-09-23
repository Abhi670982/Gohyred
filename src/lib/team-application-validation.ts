/**
 * Validation helpers for the public Join Our Team application flow.
 * All input from the public form is untrusted — validate type, length and
 * format server-side. Reuses the shared URL validator from the About Team CMS.
 */

import { validateTeamUrl, validateTeamTextField } from "./about-team-validation";

export const TEAM_ROLES = [
  "Full Stack Development",
  "Frontend Development",
  "Backend Development",
  "AI/ML",
  "Data / Analytics",
  "UI/UX Design",
  "Cybersecurity",
  "DevOps / Cloud",
  "QA / SDET",
  "Product Management",
  "Content / Marketing",
  "Sales / Business Development",
  "HR / Recruitment",
  "Other",
] as const;

export type TeamRole = (typeof TEAM_ROLES)[number];

export const isTeamRole = (value: string): value is TeamRole =>
  (TEAM_ROLES as readonly string[]).includes(value);

export const TEAM_APPLICATION_STATUSES = [
  "NEW",
  "REVIEWING",
  "SHORTLISTED",
  "REJECTED",
  "HIRED",
] as const;

export type TeamApplicationStatusValue = (typeof TEAM_APPLICATION_STATUSES)[number];

export const isTeamApplicationStatus = (
  value: string
): value is TeamApplicationStatusValue =>
  (TEAM_APPLICATION_STATUSES as readonly string[]).includes(value);

// ─── Field length limits ──────────────────────────────────────────────────────

export const APP_NAME_MAX = 100;
export const APP_EMAIL_MAX = 150;
export const APP_PHONE_MAX = 30;
export const APP_COLLEGE_MAX = 150;
export const APP_COURSE_MAX = 150;
export const APP_LOCATION_MAX = 120;
export const APP_EXPERIENCE_MAX = 120;
export const APP_INTRODUCTION_MAX = 2000;
export const APP_LINKEDIN_MAX = 500;
export const APP_GITHUB_MAX = 500;
export const APP_PORTFOLIO_MAX = 500;
export const APP_NOTES_MAX = 2000;

export const APP_GRAD_YEAR_MIN = 1950;
export const APP_GRAD_YEAR_MAX = 2100;

// ─── Resume upload constraints (mirror the resume-upload route) ──────────────

export const APP_RESUME_MIME_TYPES = [
  "application/pdf",
  "application/x-pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "application/octet-stream",
] as const;

export const APP_RESUME_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PHONE_REGEX = /^[0-9()+\-\s.]{6,25}$/;

/**
 * Strip control characters (keeps normal unicode text) and clamp to a maximum.
 * The stored value is later HTML-escaped at email-render time and auto-escaped
 * by React in the admin UI — never double-encoded at rest.
 */
export function sanitizeText(raw: unknown, max: number): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: "" };
  if (typeof raw !== "string") return { ok: false, error: "Value must be a string" };
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (cleaned.length > max) return { ok: false, error: `Value exceeds ${max} characters` };
  return { ok: true, value: cleaned };
}

export function validateRequiredText(
  raw: unknown,
  label: string,
  max: number
): { ok: true; value: string } | { ok: false; error: string } {
  const sanitized = sanitizeText(raw, max);
  if (!sanitized.ok) return sanitized;
  if (!sanitized.value) return { ok: false, error: `${label} is required` };
  return sanitized;
}

export function validateEmail(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const result = validateRequiredText(raw, "Email", APP_EMAIL_MAX);
  if (!result.ok) return result;
  if (!EMAIL_REGEX.test(result.value)) return { ok: false, error: "Email address is invalid" };
  return { ok: true, value: result.value.toLowerCase() };
}

export function validatePhone(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const result = validateRequiredText(raw, "Phone", APP_PHONE_MAX);
  if (!result.ok) return result;
  if (!PHONE_REGEX.test(result.value)) {
    return { ok: false, error: "Phone number is invalid" };
  }
  return { ok: true, value: result.value };
}

export function validateGraduationYear(raw: unknown): { ok: true; value: number } | { ok: false; error: string } {
  const n = typeof raw === "string" ? Number(raw) : raw;
  if (typeof n !== "number" || !Number.isInteger(n)) {
    return { ok: false, error: "Graduation year is required and must be a number" };
  }
  if (n < APP_GRAD_YEAR_MIN || n > APP_GRAD_YEAR_MAX) {
    return { ok: false, error: `Graduation year must be between ${APP_GRAD_YEAR_MIN} and ${APP_GRAD_YEAR_MAX}` };
  }
  return { ok: true, value: n };
}

export function validateRole(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const result = validateRequiredText(raw, "Role", 100);
  if (!result.ok) return result;
  if (!isTeamRole(result.value)) {
    return { ok: false, error: "Selected role is invalid" };
  }
  return { ok: true, value: result.value };
}

/**
 * Validate an optional http(s) URL. Empty string clears the field.
 */
export function validateOptionalUrl(raw: unknown): { ok: true; normalized: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, normalized: null };
  if (typeof raw !== "string") return { ok: false, error: "URL must be a string" };
  if (!raw.trim()) return { ok: true, normalized: null };
  const result = validateTeamUrl(raw, "http");
  if (!result.ok) return { ok: false, error: result.error || "URL is invalid" };
  return { ok: true, normalized: result.normalized || null };
}

/** Admin-only status change must come from an allowlist, never from the client shape. */
export function validateStatus(raw: unknown): { ok: true; value: TeamApplicationStatusValue } | { ok: false; error: string } {
  const result = validateRequiredText(raw, "Status", 30);
  if (!result.ok) return result;
  if (!isTeamApplicationStatus(result.value)) {
    return { ok: false, error: "Status is invalid" };
  }
  return { ok: true, value: result.value };
}

export { validateTeamTextField };