/**
 * Playwright Crawler — Retry Manager
 *
 * Handles transient failures with exponential backoff.
 * Distinguishes retryable vs non-retryable errors.
 */

export interface RetryConfig {
  maxRetries: number;
  initialDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
}

export const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxRetries: 2,
  initialDelayMs: 1000,
  maxDelayMs: 30000,
  backoffMultiplier: 2,
};

/** Error categories for classification. */
export type ErrorCategory =
  | "timeout"
  | "network"
  | "server_error"
  | "blocked"
  | "parsing"
  | "config"
  | "unknown";

/**
 * Classify an error to determine if it is retryable.
 */
export function classifyError(error: Error): {
  category: ErrorCategory;
  retryable: boolean;
} {
  const msg = (error.message || "").toLowerCase();
  const name = (error.name || "").toLowerCase();

  // Timeout errors — retryable
  if (
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    name.includes("timeout")
  ) {
    return { category: "timeout", retryable: true };
  }

  // Network errors — retryable
  if (
    msg.includes("econnreset") ||
    msg.includes("econnrefused") ||
    msg.includes("enotfound") ||
    msg.includes("socket hang up") ||
    msg.includes("net::") ||
    msg.includes("network") ||
    msg.includes("fetch failed")
  ) {
    return { category: "network", retryable: true };
  }

  // Server errors (5xx) — retryable
  if (
    msg.includes("502") ||
    msg.includes("503") ||
    msg.includes("504") ||
    msg.includes("500") ||
    msg.includes("internal server error") ||
    msg.includes("bad gateway") ||
    msg.includes("service unavailable")
  ) {
    return { category: "server_error", retryable: true };
  }

  // Blocked / CAPTCHA / anti-bot — NOT retryable
  if (
    msg.includes("captcha") ||
    msg.includes("blocked") ||
    msg.includes("access denied") ||
    msg.includes("forbidden") ||
    msg.includes("403") ||
    msg.includes("429") ||
    msg.includes("rate limit") ||
    msg.includes("too many requests")
  ) {
    return { category: "blocked", retryable: false };
  }

  // Parsing errors — NOT retryable
  if (
    msg.includes("parse") ||
    msg.includes("selector") ||
    msg.includes("element not found") ||
    msg.includes("syntax")
  ) {
    return { category: "parsing", retryable: false };
  }

  // Config errors — NOT retryable
  if (msg.includes("invalid") || msg.includes("config") || msg.includes("missing")) {
    return { category: "config", retryable: false };
  }

  // Default: retryable (transient unknown)
  return { category: "unknown", retryable: true };
}

/**
 * Execute an async operation with retry and exponential backoff.
 * Returns the result on success, or throws the last error if all retries fail.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  config: RetryConfig = DEFAULT_RETRY_CONFIG,
  context?: string
): Promise<T> {
  let lastError: Error | null = null;
  let retryCount = 0;

  for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const { category, retryable } = classifyError(err);

      if (!retryable || attempt >= config.maxRetries) {
        console.error(
          `[RetryManager] ${context || "Operation"} failed (category: ${category}, ` +
            `attempt ${attempt + 1}/${config.maxRetries + 1}): ${err.message}`
        );
        throw err;
      }

      retryCount++;
      const delay = Math.min(
        config.initialDelayMs * Math.pow(config.backoffMultiplier, attempt),
        config.maxDelayMs
      );

      console.warn(
        `[RetryManager] ${context || "Operation"} failed (category: ${category}, ` +
          `attempt ${attempt + 1}/${config.maxRetries + 1}). Retrying in ${delay}ms...`
      );

      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError || new Error("Retry failed with unknown error");
}
