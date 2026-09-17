/**
 * Transient-vs-permanent error classification + error category derivation for
 * Company Careers per-company fetches.
 *
 * Transient errors (retriable): network failure, timeout, HTTP 429, temporary
 * 5xx (502/503/504).
 * Permanent errors (never retried): HTTP 400/401/403/404/410, malformed
 * payloads, missing adapters.
 */

export type CompanyErrorCategory =
  | "TIMEOUT"
  | "RATE_LIMIT"
  | "NETWORK"
  | "HTTP_ERROR"
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  | "MALFORMED"
  | "UNKNOWN";

export function extractHttpStatus(message: string): number | null {
  const match = message?.match(/\b(?:HTTP[\s/]*|status[\s:]*)(\d{3})\b/i) || message?.match(/\b(\d{3})\b/);
  if (!match) return null;
  const status = parseInt(match[1], 10);
  return Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
}

export function isTransientError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? "");
  const lower = message.toLowerCase();

  // Network / timeout signals (no HTTP status involved).
  if (
    lower.includes("timeout") ||
    lower.includes("abort") ||
    lower.includes("ecoonreset") ||
    lower.includes("etimedout") ||
    lower.includes("socket hang up") ||
    lower.includes("network error") ||
    lower.includes("fetch failed") ||
    lower.includes("econnrefused") ||
    lower.includes("eai_again") ||
    lower.includes("eai_againtemporary failure")
  ) {
    return true;
  }

  const status = extractHttpStatus(message);
  if (status !== null) {
    // Only 429 and temporary 5xx are retriable. Never retry 4xx (bad request,
    // auth, not-found) or malformed responses.
    return status === 429 || status >= 500;
  }

  return false;
}

export function classifyCompanyError(err: unknown): CompanyErrorCategory {
  const message = err instanceof Error ? err.message : String(err ?? "");
  const lower = message.toLowerCase();

  if (lower.includes("timeout") || lower.includes("abort") || lower.includes("socket hang up")) {
    return "TIMEOUT";
  }
  if (lower.includes("429") || lower.includes("rate limit") || lower.includes("too many requests")) {
    return "RATE_LIMIT";
  }
  if (lower.includes("401") || lower.includes("403") || lower.includes("unauthorized") || lower.includes("forbidden")) {
    return "UNAUTHORIZED";
  }
  if (lower.includes("404") || lower.includes("not found") || lower.includes("no such board") || lower.includes("unknown company")) {
    return "NOT_FOUND";
  }
  const status = extractHttpStatus(message);
  if (status !== null) {
    return status === 429 ? "RATE_LIMIT" : "HTTP_ERROR";
  }
  if (/ecoonreset|etimedout|econnrefused|eai_again|network|fetch failed/.test(lower)) {
    return "NETWORK";
  }
  if (lower.includes("malformed") || lower.includes("invalid")) {
    return "MALFORMED";
  }
  return "UNKNOWN";
}