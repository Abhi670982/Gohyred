/**
 * Playwright Crawler — Proxy Configuration
 *
 * Reads BrightData SERP proxy credentials from environment variables.
 * Used by providers that face anti-bot blocks (Naukri, Foundit, Glassdoor).
 *
 * BrightData SERP API proxy format:
 *   server: brd.superproxy.io:33335
 *   username: brd-customer-<CUSTOMER_ID>-zone-<ZONE>-session-<SESSION_ID>
 *   password: <PASSWORD>
 *
 * Environment variables:
 *   BRIGHTDATA_API_KEY    — BrightData API key (used for header-based proxy)
 *   BRIGHTDATA_SERP_USER  — Proxy username for SERP proxy (optional)
 *   BRIGHTDATA_SERP_PASS  — Proxy password for SERP proxy (optional)
 *   BRIGHTDATA_SERP_HOST  — Proxy host (default: brd.superproxy.io:33335)
 *
 * If SERP proxy credentials are not configured, providers should
 * fall back to direct access and handle blocks gracefully.
 */

export interface ProxyConfig {
  server: string;
  username: string;
  password: string;
}

/**
 * Get BrightData SERP proxy configuration.
 * Returns null if proxy is not configured — providers should handle this gracefully.
 */
export function getBrightDataProxyConfig(
  sessionId?: string
): ProxyConfig | null {
  const apiKey = process.env.BRIGHTDATA_API_KEY || process.env.BRIGHTDATA_KEY || "";
  const serpUser = process.env.BRIGHTDATA_SERP_USER || "";
  const serpPass = process.env.BRIGHTDATA_SERP_PASS || "";
  const serpHost = process.env.BRIGHTDATA_SERP_HOST || "brd.superproxy.io:33335";

  // If explicit SERP proxy credentials are provided, use them
  if (serpUser && serpPass) {
    const sessionSuffix = sessionId ? `-session-${sessionId}` : "";
    return {
      server: `http://${serpHost}`,
      username: serpUser + sessionSuffix,
      password: serpPass,
    };
  }

  // If only API key is available, construct proxy username from it
  // BrightData SERP API supports API key as proxy authentication
  if (apiKey) {
    const zone = "serp";
    const sessionSuffix = sessionId ? `-session-${sessionId}` : "";
    return {
      server: `http://${serpHost}`,
      username: `brd-customer-${apiKey}-zone-${zone}${sessionSuffix}`,
      password: "PLACEHOLDER_USE_API_KEY",
    };
  }

  return null;
}

/**
 * Check if any proxy infrastructure is configured.
 */
export function isProxyAvailable(): boolean {
  return getBrightDataProxyConfig() !== null;
}
