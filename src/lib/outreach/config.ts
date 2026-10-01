/**
 * Server-only configuration for the outreach pipeline.
 *
 * SECURITY RULES enforced here:
 *  - Every value read is server-only. Nothing in this module is imported by a
 *    client component, and no value here is ever placed in a NEXT_PUBLIC_ var.
 *  - `describeProviderConfig()` returns PRESENCE BOOLEANS ONLY. It is the only
 *    function safe to log. `getApolloApiKey()` and friends are the raw readers
 *    and must never have their return value interpolated into a log line.
 *
 * KEY NAMING: Gohyred provisions `APPOLLO_API_KEY` (double P). A conventional
 * `APOLLO_API_KEY` is accepted as a secondary so either name works without a
 * code change. The provisioned name wins. No fallback secret is ever invented —
 * a missing key simply disables the provider.
 */

import type { ProviderName } from "./constants";

export interface ProviderAvailability {
  provider: ProviderName;
  enabled: boolean;
  /** Reason the provider is disabled. Safe to log — never contains a secret. */
  reason?: string;
}

function readEnv(...names: string[]): string | null {
  for (const name of names) {
    const value = process.env[name];
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return null;
}

/**
 * Apollo's provisioned key. `APPOLLO_API_KEY` first, then `APOLLO_API_KEY`.
 * Returns null when neither is set — callers must treat that as "disabled".
 */
export function getApolloApiKey(): string | null {
  return readEnv("APPOLLO_API_KEY", "APOLLO_API_KEY");
}

export function getProspeoApiKey(): string | null {
  return readEnv("PROSPEO_API_KEY");
}

/** Official BBOT Docker image. Tagged explicitly: no `:latest` by design. */
export function getBbotDockerImage(): string {
  return readEnv("BBOT_DOCKER_IMAGE") || "blacklanternsecurity/bbot:stable-full";
}

/**
 * Path to the OpenEnrich local build (`dist/cli.js`). OpenEnrich is not
 * published to npm and ships no Dockerfile, so it is installed out-of-band via
 * clone + `npm install` and referenced by absolute path. See
 * docs/outreach/email-intelligence.md.
 */
export function getOpenEnrichCliPath(): string | null {
  return readEnv("OPENENRICH_CLI_PATH");
}

/** Absolute path to the docker binary, or null to rely on PATH resolution. */
export function getDockerBinary(): string {
  return readEnv("DOCKER_BIN") || "docker";
}

/**
 * Master switch. DEFAULT-OFF: without an explicit truthy `OUTREACH_ENABLED`,
 * nothing is enqueued, no worker starts, and the listing read model answers
 * from memory. This feature can spawn Docker containers and spend money on paid
 * fallbacks, so it must be turned on deliberately per environment rather than
 * switching itself on in production because someone set an API key.
 *
 * Accepted truthy values: 1, true, yes, on (case-insensitive).
 */
export function isOutreachEnabled(): boolean {
  const flag = readEnv("OUTREACH_ENABLED");
  if (!flag) return false;
  const value = flag.toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

export function isBbotEnabled(): boolean {
  return readEnv("OUTREACH_BBOT_ENABLED")?.toLowerCase() !== "false";
}

export function isOpenEnrichEnabled(): boolean {
  return readEnv("OUTREACH_OPENENRICH_ENABLED")?.toLowerCase() !== "false";
}

/**
 * Report which providers are usable. BOOLEAN PRESENCE ONLY — this is the
 * function the observability layer calls. It deliberately cannot return a key.
 */
export function describeProviderConfig(): {
  outreachEnabled: boolean;
  providers: ProviderAvailability[];
} {
  const bbotEnabled = isOutreachEnabled() && isBbotEnabled();
  const openEnrichEnabled = isOutreachEnabled() && isOpenEnrichEnabled();
  const apolloKey = getApolloApiKey();
  const prospeoKey = getProspeoApiKey();

  const providers: ProviderAvailability[] = [
    {
      provider: "BBOT",
      enabled: bbotEnabled,
      reason: bbotEnabled ? undefined : "disabled by OUTREACH_BBOT_ENABLED / OUTREACH_ENABLED",
    },
    {
      provider: "OPENENRICH",
      enabled: openEnrichEnabled && getOpenEnrichCliPath() !== null,
      reason:
        !openEnrichEnabled
          ? "disabled by OUTREACH_OPENENRICH_ENABLED / OUTREACH_ENABLED"
          : getOpenEnrichCliPath() === null
            ? "OPENENRICH_CLI_PATH not set"
            : undefined,
    },
    {
      provider: "APOLLO",
      enabled: isOutreachEnabled() && apolloKey !== null,
      reason: isOutreachEnabled() && apolloKey === null ? "APPOLLO_API_KEY not set" : undefined,
    },
    {
      provider: "PROSPEO",
      enabled: isOutreachEnabled() && prospeoKey !== null,
      reason: isOutreachEnabled() && prospeoKey === null ? "PROSPEO_API_KEY not set" : undefined,
    },
  ];

  return { outreachEnabled: isOutreachEnabled(), providers };
}

/** Convenience for the worker banner — never prints a secret. */
export function formatProviderSummary(): string {
  const { providers } = describeProviderConfig();
  return providers.map((p) => `${p.provider}=${p.enabled ? "on" : `off (${p.reason})`}`).join(" ");
}