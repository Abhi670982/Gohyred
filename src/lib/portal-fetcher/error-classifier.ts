export type CrawlerErrorCategory =
  | "AUTH_ERROR"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "RATE_LIMITED"
  | "ACCOUNT_LIMIT"
  | "TIMEOUT"
  | "NETWORK_ERROR"
  | "SERVER_ERROR"
  | "PARSER_ERROR"
  | "NO_DATA"
  | "UNAUTHORIZED_PROVIDER_ACCESS"
  | "UNKNOWN_ERROR";

export interface ErrorClassification {
  category: CrawlerErrorCategory;
  isHardFailure: boolean; // Must NOT retry; immediately fall back
  isTransient: boolean;   // Eligible for limited retries with backoff
  isRateLimit: boolean;   // Rate limited (429)
  message: string;
}

export function classifyCrawlerError(error: any): ErrorClassification {
  if (!error) {
    return {
      category: "UNKNOWN_ERROR",
      isHardFailure: false,
      isTransient: false,
      isRateLimit: false,
      message: "Unknown error",
    };
  }

  const msg = typeof error === "string" ? error : error.message || String(error);
  const lower = msg.toLowerCase();
  const status = typeof error.status === "number" ? error.status : typeof error.statusCode === "number" ? error.statusCode : null;

  // 1. Context Security Error
  if (lower.includes("unauthorized_provider_access")) {
    return {
      category: "UNAUTHORIZED_PROVIDER_ACCESS",
      isHardFailure: true,
      isTransient: false,
      isRateLimit: false,
      message: msg,
    };
  }

  // 2. Account Limit / Quota Hard Limits
  if (
    status === 402 ||
    lower.includes("apify_quota_exceeded") ||
    lower.includes("apify_preflight_quota_exceeded") ||
    lower.includes("monthly usage hard limit exceeded") ||
    lower.includes("user-over-monthly-usage-limit") ||
    lower.includes("account_limit") ||
    lower.includes("credit limit") ||
    lower.includes("usage limit exceeded") ||
    lower.includes("billing limit") ||
    lower.includes("insufficient credit") ||
    lower.includes("insufficient funds") ||
    lower.includes("insufficient balance") ||
    lower.includes("quota_exceeded") ||
    lower.includes("payment_required") ||
    lower.includes("platform-feature-disabled") ||
    lower.includes("account limits were reached") ||
    (status === 403 && (lower.includes("limit") || lower.includes("quota") || lower.includes("credit") || lower.includes("usage")))
  ) {
    return {
      category: "ACCOUNT_LIMIT",
      isHardFailure: true,
      isTransient: false,
      isRateLimit: false,
      message: msg,
    };
  }

  // 3. Auth Errors (401)
  if (status === 401 || lower.includes("401") || lower.includes("unauthorized") || lower.includes("invalid token")) {
    return {
      category: "AUTH_ERROR",
      isHardFailure: true,
      isTransient: false,
      isRateLimit: false,
      message: msg,
    };
  }

  // 4. Forbidden (403)
  if (status === 403 || lower.includes("403") || lower.includes("forbidden") || lower.includes("permission denied")) {
    return {
      category: "FORBIDDEN",
      isHardFailure: true,
      isTransient: false,
      isRateLimit: false,
      message: msg,
    };
  }

  // 5. Not Found (404 / Missing Actor)
  if (
    status === 404 ||
    lower.includes("404") ||
    lower.includes("does not exist") ||
    lower.includes("not_found") ||
    lower.includes("invalid_actor")
  ) {
    return {
      category: "NOT_FOUND",
      isHardFailure: true,
      isTransient: false,
      isRateLimit: false,
      message: msg,
    };
  }

  // 6. Rate Limited (429)
  if (status === 429 || lower.includes("429") || lower.includes("too many requests") || lower.includes("rate limit")) {
    return {
      category: "RATE_LIMITED",
      isHardFailure: false,
      isTransient: true,
      isRateLimit: true,
      message: msg,
    };
  }

  // 7. Timeouts
  if (status === 408 || lower.includes("timeout") || lower.includes("timed out") || lower.includes("etimedout")) {
    return {
      category: "TIMEOUT",
      isHardFailure: false,
      isTransient: true,
      isRateLimit: false,
      message: msg,
    };
  }

  // 8. Network / Connection Errors
  if (
    lower.includes("econnrefused") ||
    lower.includes("econnreset") ||
    lower.includes("fetch failed") ||
    lower.includes("network error") ||
    lower.includes("socket hang up")
  ) {
    return {
      category: "NETWORK_ERROR",
      isHardFailure: false,
      isTransient: true,
      isRateLimit: false,
      message: msg,
    };
  }

  // 9. Server Errors (500, 502, 503, 504)
  if (
    (status && status >= 500 && status <= 599) ||
    lower.includes("500") ||
    lower.includes("502") ||
    lower.includes("503") ||
    lower.includes("504") ||
    lower.includes("bad gateway") ||
    lower.includes("service unavailable")
  ) {
    return {
      category: "SERVER_ERROR",
      isHardFailure: false,
      isTransient: true,
      isRateLimit: false,
      message: msg,
    };
  }

  // 10. Parser / Invalid Format Error
  if (lower.includes("parser") || lower.includes("invalid json") || lower.includes("cheerio")) {
    return {
      category: "PARSER_ERROR",
      isHardFailure: true,
      isTransient: false,
      isRateLimit: false,
      message: msg,
    };
  }

  return {
    category: "UNKNOWN_ERROR",
    isHardFailure: false,
    isTransient: true,
    isRateLimit: false,
    message: msg,
  };
}
