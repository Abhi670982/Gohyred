/**
 * Prospeo — provider 4 of the waterfall. FALLBACK ONLY.
 *
 * ─── API CONTRACT (verified against prospeo.io/api-docs) ───────────────────
 *  - Host: https://api.prospeo.io — there is NO version path segment.
 *  - Auth: `X-KEY` header (not `x-api-key`, not `Authorization`).
 *  - Endpoint: `POST /enrich-person` with `{ only_verified_email, data }`.
 *  - `/email-finder`, `/email-verifier`, `/mobile-finder`, `/domain-search` and
 *    `/social-url-enrichment` are DEPRECATED with a removal date. We do not use
 *    them.
 *  - There is NO `domain` parameter — the field is `company_website`, which
 *    accepts a bare domain or a URL.
 *  - `only_verified_email: true` means Prospeo returns ONLY verified emails and
 *    does not charge for a miss.
 *
 * ─── TWO NON-OBVIOUS TRAPS ────────────────────────────────────────────────
 *  1. `person.email` is an OBJECT, not a string. `status` is VERIFIED or
 *     UNAVAILABLE — there is no CATCH_ALL state on this endpoint, and no
 *     numeric confidence score anywhere.
 *  2. `revealed` is a mandatory gate. When `revealed` is false, `email` holds a
 *     MASKED snippet like `eoghan.*****@intercom.com` — a non-empty string that
 *     would pass a naive truthiness check and then hard-bounce. We reject any
 *     value containing `*` as well.
 *
 *  3. A "no match" is HTTP **400** with `{ error: true, error_code: "NO_MATCH" }`,
 *     not a 404. The `error` flag must be inspected BEFORE anything else, or a
 *     perfectly normal uncharged miss is treated as a failure. A bad API key is
 *     also 400 (`INVALID_API_KEY`), NOT 401.
 */

import { PROVIDER_TIMEOUT_MS } from "../constants";
import { getProspeoApiKey, isOutreachEnabled } from "../config";
import { normalizeEmailAddress, isSameBusinessDomain } from "../domain";
import { outreachLog } from "../logging";
import type { EmailCandidate, ProviderOutcome, ProviderRunInput, VerificationProvider } from "./types";

const PROSPEO_BASE = "https://api.prospeo.io";

interface ProspeoEmail {
  status?: "VERIFIED" | "UNAVAILABLE" | null;
  revealed?: boolean | null;
  email?: string | null;
  verification_method?: "SMTP" | "BOUNCEBAN" | null;
}

interface ProspeoPerson {
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  linkedin_url?: string | null;
  current_job_title?: string | null;
  email?: ProspeoEmail | null;
}

interface ProspeoOk {
  error?: false;
  free_enrichment?: boolean;
  person?: ProspeoPerson | null;
}

interface ProspeoErr {
  error?: true;
  error_code?: string;
}

/**
 * Three gates, all mandatory:
 *   status === VERIFIED  AND  revealed === true  AND  value is unmasked.
 * Exported so the gates are directly unit-tested.
 */
export function extractProspeoVerifiedEmail(body: ProspeoOk | ProspeoErr): {
  email: string | null;
  verified: boolean;
  reason: string;
  charged: boolean;
  method: string | null;
  title?: string | null;
  linkedinUrl?: string | null;
} {
  if ((body as ProspeoErr).error === true) {
    return { email: null, verified: false, reason: `prospeo ${(body as ProspeoErr).error_code}`, charged: false, method: null };
  }

  const ok = body as ProspeoOk;
  const person = ok.person;
  if (!person) {
    return { email: null, verified: false, reason: "no person in response", charged: !ok.free_enrichment, method: null };
  }

  const email = person.email;
  if (!email || email.status !== "VERIFIED") {
    return {
      email: null,
      verified: false,
      reason: email ? `email status=${email.status ?? "absent"}` : "no email object",
      charged: !ok.free_enrichment,
      method: email?.verification_method ?? null,
    };
  }

  if (email.revealed !== true) {
    return { email: null, verified: false, reason: "verified but not revealed", charged: !ok.free_enrichment, method: email.verification_method ?? null };
  }

  const raw = email.email?.trim();
  if (!raw || raw.includes("*")) {
    return { email: null, verified: false, reason: "revealed value is masked", charged: !ok.free_enrichment, method: email.verification_method ?? null };
  }

  const normalized = normalizeEmailAddress(raw);
  if (!normalized) {
    return { email: null, verified: false, reason: "email failed normalization", charged: !ok.free_enrichment, method: email.verification_method ?? null };
  }

  return {
    email: normalized.normalizedEmail,
    verified: true,
    reason: "VERIFIED + revealed + unmasked",
    charged: !ok.free_enrichment,
    method: email.verification_method ?? null,
    title: person.current_job_title ?? null,
    linkedinUrl: person.linkedin_url ?? null,
  };
}

export class ProspeoEnrichmentProvider implements VerificationProvider {
  readonly name = "PROSPEO" as const;

  isEnabled(): boolean {
    return isOutreachEnabled() && getProspeoApiKey() !== null;
  }

  async verify(input: ProviderRunInput & { emails: string[] }): Promise<ProviderOutcome> {
    if (!isOutreachEnabled()) return { kind: "disabled", reason: "OUTREACH_ENABLED=false" };
    const apiKey = getProspeoApiKey();
    if (!apiKey) return { kind: "disabled", reason: "PROSPEO_API_KEY not set" };

    const people = input.people ?? [];
    if (people.length === 0) return { kind: "no_result", notes: "no named people to enrich" };

    const timeoutMs = Number(process.env.OUTREACH_PROSPEO_TIMEOUT_MS) || PROVIDER_TIMEOUT_MS.PROSPEO;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onOuterAbort = () => controller.abort();
    input.signal?.addEventListener("abort", onOuterAbort, { once: true });

    const candidates: EmailCandidate[] = [];
    let rateLimited = false;
    let unauthorized = false;
    let credits = 0;

    try {
      for (const person of people) {
        if (controller.signal.aborted) break;

        const fullName =
          person.fullName ?? [person.firstName, person.lastName].filter(Boolean).join(" ") ?? "";
        const data: Record<string, string> = {
          // company_website is preferred over company_name: same-name companies
          // otherwise produce mismatches.
          company_website: input.domain,
          full_name: fullName,
        };
        if (person.linkedinUrl) data.linkedin_url = person.linkedinUrl;

        try {
          const response = await fetch(`${PROSPEO_BASE}/enrich-person`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-KEY": apiKey },
            body: JSON.stringify({ only_verified_email: true, data }),
            signal: controller.signal,
          });

          let json: ProspeoOk | ProspeoErr | null = null;
          try {
            json = (await response.json()) as ProspeoOk | ProspeoErr;
          } catch {
            json = null;
          }

          if (response.status === 429) {
            rateLimited = true;
            outreachLog.warn("outreach.provider.prospeo.rate_limited", {
              provider: "PROSPEO",
              domain: input.domain,
              errorCategory: "rate_limited",
            });
            break;
          }

          if (!json) {
            outreachLog.warn("outreach.provider.prospeo.error", {
              provider: "PROSPEO",
              domain: input.domain,
              errorCategory: "bad_response",
              outcome: `http_${response.status}`,
            });
            continue;
          }

          // NO_MATCH arrives as HTTP 400. Inspect the error flag before status.
          const code = (json as ProspeoErr).error_code;
          if (code === "INVALID_API_KEY") {
            unauthorized = true;
            break;
          }

          const extracted = extractProspeoVerifiedEmail(json);
          if (extracted.charged) credits += 1;

          if (
            extracted.verified &&
            extracted.email &&
            !isSameBusinessDomain(extracted.email.split("@")[1], input.domain)
          ) {
            outreachLog.info("outreach.provider.prospeo.rejected", {
              provider: "PROSPEO",
              domain: input.domain,
              outcome: "domain_mismatch",
            });
            continue;
          }

          if (extracted.verified && extracted.email) {
            candidates.push({
              email: extracted.email,
              source: "PROSPEO",
              discoveryMethod: `prospeo:enrich-person:${extracted.method ?? "unknown"}`,
              verificationStatus: "VERIFIED",
              verificationMethod: "PROSPEO",
              verifiedAt: new Date(),
              hasVerificationExpiry: true,
              contact: {
                name: fullName || undefined,
                firstName: person.firstName ?? undefined,
                lastName: person.lastName ?? undefined,
                title: extracted.title ?? person.title ?? undefined,
                linkedinUrl: extracted.linkedinUrl ?? person.linkedinUrl ?? undefined,
              },
            });
          }
        } catch {
          if (controller.signal.aborted) break;
          outreachLog.warn("outreach.provider.prospeo.error", {
            provider: "PROSPEO",
            domain: input.domain,
            errorCategory: "network",
          });
        }
      }
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", onOuterAbort);
    }

    outreachLog.info("outreach.provider.prospeo", {
      provider: "PROSPEO",
      domain: input.domain,
      candidateCount: candidates.length,
      creditCost: credits,
      outcome: candidates.length > 0 ? "ok" : rateLimited ? "rate_limited" : "no_result",
    });

    if (candidates.length > 0) return { kind: "ok", candidates, costCredits: credits };
    if (unauthorized) return { kind: "unauthorized", notes: "prospeo rejected the API key (400 INVALID_API_KEY)" };
    if (rateLimited) return { kind: "rate_limited", notes: "prospeo rate limited" };
    return { kind: "no_result", notes: "prospeo returned no verified emails" };
  }
}

export const prospeoEnrichmentProvider = new ProspeoEnrichmentProvider();