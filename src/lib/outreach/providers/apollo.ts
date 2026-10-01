/**
 * Apollo.io — provider 3 of the waterfall. FALLBACK ONLY.
 *
 * ─── API CONTRACT (verified against docs.apollo.io) ────────────────────────
 *  - Base: https://api.apollo.io/api/v1
 *  - Auth: `x-api-key` header. NOT `Authorization: Bearer` — that returns 401.
 *  - Enrichment is POST with QUERY-STRING parameters (a JSON body is ignored),
 *    which is the single most common integration mistake with this API.
 *  - `email_status` is lowercase and has exactly three values:
 *    `verified` | `extrapolated` | `unavailable`. Do not conflate it with the
 *    SEARCH-FILTER enum (`verified`/`unverified`/`likely to engage`/`unavailable`).
 *
 * ─── THE PLACEHOLDER TRAP ──────────────────────────────────────────────────
 * Apollo sometimes returns the literal string `email_not_unlocked@domain.com`
 * alongside `email_status: "verified"` for people who are not contacts. It is a
 * non-empty string, so a naive `if (person.email)` passes it straight through as
 * a deliverable address. We reject it explicitly below, and require
 * `email_status === "verified"` AND a non-placeholder value. `email_status`
 * alone is NOT sufficient evidence of verification.
 *
 * This adapter NEVER requests personal emails (`reveal_personal_emails` is not
 * set) and never reveals phone numbers.
 */

import { PROVIDER_TIMEOUT_MS } from "../constants";
import { getApolloApiKey, isOutreachEnabled } from "../config";
import { normalizeEmailAddress, isSameBusinessDomain } from "../domain";
import { outreachLog } from "../logging";
import type { EmailCandidate, ProviderOutcome, ProviderRunInput, VerificationProvider } from "./types";

const APOLLO_BASE = "https://api.apollo.io/api/v1";
const APOLLO_PLACEHOLDER_EMAIL = "email_not_unlocked@domain.com";

type ApolloEmailStatus = "verified" | "extrapolated" | "unavailable";

interface ApolloPersonOrganization {
  primary_domain?: string | null;
  website_url?: string | null;
}

interface ApolloPerson {
  first_name?: string | null;
  last_name?: string | null;
  name?: string | null;
  title?: string | null;
  linkedin_url?: string | null;
  email?: string | null;
  email_status?: ApolloEmailStatus | null;
  extrapolated_email_confidence?: number | null;
  match_confidence?: "high" | "medium" | "low" | "none" | null;
  organization?: ApolloPersonOrganization | null;
}

interface ApolloMatchResponse {
  person?: ApolloPerson | null;
}

interface ApolloErrorBody {
  error?: string;
  error_code?: string;
  error_details?: { code?: string; message?: string };
  message?: string;
}

/**
 * Decide whether an Apollo response may be stored as VERIFIED.
 * Exported for direct unit testing of the placeholder + status gates.
 */
export function extractApolloVerifiedEmail(body: ApolloMatchResponse): {
  email: string | null;
  verified: boolean;
  reason: string;
  matchConfidence: string;
  title?: string | null;
  linkedinUrl?: string | null;
} {
  const person = body.person;
  if (!person) return { email: null, verified: false, reason: "no person in response", matchConfidence: "none" };

  const matchConfidence = person.match_confidence ?? "none";
  if (matchConfidence === "none") {
    return { email: null, verified: false, reason: "match_confidence=none", matchConfidence };
  }

  const raw = person.email?.trim();
  if (!raw) {
    return { email: null, verified: false, reason: "no email field", matchConfidence };
  }
  if (raw.toLowerCase() === APOLLO_PLACEHOLDER_EMAIL) {
    return { email: null, verified: false, reason: "apollo placeholder email", matchConfidence };
  }
  if (person.email_status !== "verified") {
    return {
      email: null,
      verified: false,
      reason: `email_status=${person.email_status ?? "absent"}`,
      matchConfidence,
    };
  }

  const normalized = normalizeEmailAddress(raw);
  if (!normalized) {
    return { email: null, verified: false, reason: "email failed normalization", matchConfidence };
  }

  return {
    email: normalized.normalizedEmail,
    verified: true,
    reason: "email_status=verified and not placeholder",
    matchConfidence,
    title: person.title ?? null,
    linkedinUrl: person.linkedin_url ?? null,
  };
}

export class ApolloEnrichmentProvider implements VerificationProvider {
  readonly name = "APOLLO" as const;

  isEnabled(): boolean {
    return isOutreachEnabled() && getApolloApiKey() !== null;
  }

  async verify(input: ProviderRunInput & { emails: string[] }): Promise<ProviderOutcome> {
    if (!isOutreachEnabled()) return { kind: "disabled", reason: "OUTREACH_ENABLED=false" };
    const apiKey = getApolloApiKey();
    if (!apiKey) return { kind: "disabled", reason: "APPOLLO_API_KEY not set" };

    const people = input.people ?? [];
    if (people.length === 0) {
      return { kind: "no_result", notes: "no named people to enrich" };
    }

    const timeoutMs = Number(process.env.OUTREACH_APOLLO_TIMEOUT_MS) || PROVIDER_TIMEOUT_MS.APOLLO;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onOuterAbort = () => controller.abort();
    input.signal?.addEventListener("abort", onOuterAbort, { once: true });

    const candidates: EmailCandidate[] = [];
    let rateLimited = false;
    let unauthorized = false;

    try {
      for (const person of people) {
        if (controller.signal.aborted) break;

        // First/last + domain is the highest-confidence pairing Apollo accepts
        // short of a LinkedIn URL, which we prefer when we already have one.
        const params = new URLSearchParams();
        params.set("organization_name", input.companyName);
        params.set("domain", input.domain);
        if (person.firstName) params.set("first_name", person.firstName);
        if (person.lastName) params.set("last_name", person.lastName);
        if (!person.firstName && person.fullName) {
          const [first, ...rest] = person.fullName.trim().split(/\s+/);
          params.set("first_name", first);
          if (rest.length > 0) params.set("last_name", rest.join(" "));
        }
        if (person.linkedinUrl) params.set("linkedin_url", person.linkedinUrl);

        try {
          const response = await fetch(`${APOLLO_BASE}/people/match?${params.toString()}`, {
            method: "POST",
            headers: {
              "x-api-key": apiKey,
              "Content-Type": "application/json",
              "Cache-Control": "no-cache",
            },
            signal: controller.signal,
          });

          if (response.status === 429) {
            const retryAfter = Number(response.headers.get("retry-after") ?? "") || undefined;
            rateLimited = true;
            outreachLog.warn("outreach.provider.apollo.rate_limited", {
              provider: "APOLLO",
              domain: input.domain,
              errorCategory: "rate_limited",
              retryAfterSeconds: retryAfter ?? null,
            });
            break;
          }
          if (response.status === 401 || response.status === 403) {
            unauthorized = true;
            break;
          }
          if (!response.ok) {
            outreachLog.warn("outreach.provider.apollo.error", {
              provider: "APOLLO",
              domain: input.domain,
              errorCategory: response.status >= 500 ? "network" : "bad_response",
              outcome: `http_${response.status}`,
            });
            continue;
          }

          const body = (await response.json()) as ApolloMatchResponse & ApolloErrorBody;
          const extracted = extractApolloVerifiedEmail(body);

          // Even a verified Apollo address must live on the company's domain.
          // Apollo occasionally returns the email's own domain rather than the
          // organization's, and a personal address must never be promoted.
          if (
            extracted.verified &&
            extracted.email &&
            !isSameBusinessDomain(extracted.email.split("@")[1], input.domain)
          ) {
            outreachLog.info("outreach.provider.apollo.rejected", {
              provider: "APOLLO",
              domain: input.domain,
              outcome: "domain_mismatch",
            });
            continue;
          }

          if (extracted.verified && extracted.email) {
            candidates.push({
              email: extracted.email,
              source: "APOLLO",
              discoveryMethod: `apollo:people/match:${extracted.matchConfidence}`,
              verificationStatus: "VERIFIED",
              verificationMethod: "APOLLO",
              verifiedAt: new Date(),
              hasVerificationExpiry: true,
              contact: {
                name:
                  [person.firstName, person.lastName].filter(Boolean).join(" ") ||
                  person.fullName ||
                  undefined,
                firstName: person.firstName ?? undefined,
                lastName: person.lastName ?? undefined,
                title: extracted.title ?? person.title ?? undefined,
                linkedinUrl: extracted.linkedinUrl ?? person.linkedinUrl ?? undefined,
              },
            });
          }
        } catch {
          if (controller.signal.aborted) break;
          outreachLog.warn("outreach.provider.apollo.error", {
            provider: "APOLLO",
            domain: input.domain,
            errorCategory: "network",
          });
        }
      }
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", onOuterAbort);
    }

    outreachLog.info("outreach.provider.apollo", {
      provider: "APOLLO",
      domain: input.domain,
      candidateCount: candidates.length,
      outcome: candidates.length > 0 ? "ok" : rateLimited ? "rate_limited" : "no_result",
    });

    if (candidates.length > 0) return { kind: "ok", candidates, costCredits: candidates.length };
    if (unauthorized) return { kind: "unauthorized", notes: "apollo rejected the API key" };
    if (rateLimited) return { kind: "rate_limited", notes: "apollo rate limited" };
    return { kind: "no_result", notes: "apollo returned no verified work emails" };
  }
}

export const apolloEnrichmentProvider = new ApolloEnrichmentProvider();