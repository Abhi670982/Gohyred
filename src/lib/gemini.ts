/**
 * Centralized Google Gemini API Configuration Helper
 * Standardizes API key resolution with graceful backwards-compatible fallbacks.
 *
 * Precedence:
 * 1. GEMINI_API_KEY (Preferred standard)
 * 2. GOOGLE_GEMINI_API_KEY (Fallback)
 * 3. GOOGLE_GENERATIVE_AI_API_KEY (Fallback)
 */

/**
 * Returns the configured Gemini API key, checking environment variables in precedence order.
 * Returns undefined if no key is configured.
 */
export function getGeminiApiKey(): string | undefined {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_GEMINI_API_KEY,
    process.env.GOOGLE_GENERATIVE_AI_API_KEY,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === "string") {
      const trimmed = candidate.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }

  return undefined;
}

/**
 * Returns true if a Gemini API key is configured.
 */
export function hasGeminiApiKey(): boolean {
  return !!getGeminiApiKey();
}

/**
 * Returns the Gemini API key or throws a descriptive error if missing.
 */
export function requireGeminiApiKey(): string {
  const key = getGeminiApiKey();
  if (!key) {
    throw new Error(
      "GEMINI_NOT_CONFIGURED: Gemini API key is missing. Set GEMINI_API_KEY in your environment variables."
    );
  }
  return key;
}
