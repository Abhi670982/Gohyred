/**
 * Shared constants for the Company Careers crawler controller/service.
 */

export const COMPANY_CAREER_TRIGGER_SCHEDULED = "COMPANY_CAREER_SCHEDULED";
export const COMPANY_CAREER_TRIGGER_ADMIN = "COMPANY_CAREER_ADMIN";
export const COMPANY_CAREER_TRIGGER_GH_ACTIONS = "COMPANY_CAREER_GH_ACTIONS";

/**
 * All triggeredBy markers used by Company Careers crawler runs. Portal
 * monitoring (crawler-stats) must EXCLUDE these from its run queries so
 * careers runs never pollute portal stats or block the portal trigger.
 */
export const COMPANY_CAREER_TRIGGERS = [
  COMPANY_CAREER_TRIGGER_SCHEDULED,
  COMPANY_CAREER_TRIGGER_ADMIN,
  COMPANY_CAREER_TRIGGER_GH_ACTIONS,
];

export const COMPANY_CAREER_DEFAULT_KEYWORD = "software engineer";

/** Stale lock/run reclaim threshold (mirrors crawler-stats 30-min window). */
export const COMPANY_CAREER_STALE_THRESHOLD_MS = 30 * 60 * 1000;

/** Max transient retries per company before it is recorded as FAILED. */
export function getCompanyFetchRetryLimit(): number {
  const raw = process.env.COMPANY_CAREER_RETRIES ?? "3";
  const val = parseInt(raw, 10);
  return Number.isFinite(val) && val >= 0 ? val : 3;
}

/** Bounded concurrency for per-company ATS fetches (CareersAdapter batch). */
export function getCompanyFetchConcurrency(): number {
  const raw = process.env.COMPANY_CAREER_CONCURRENCY ?? "10";
  const val = parseInt(raw, 10);
  return Number.isFinite(val) && val >= 1 ? val : 10;
}