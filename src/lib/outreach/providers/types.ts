/**
 * Provider contracts for the email-intelligence waterfall.
 *
 * Every provider is expressed as a plain async function returning a candidate
 * list plus an outcome. Nothing here knows about Prisma or BullMQ, which is what
 * makes the waterfall unit-testable with fakes (see
 * tests/unit/outreach-waterfall.test.ts).
 */

import type { ProviderName, RoleCategory, VerificationMethod, VerificationStatus } from "../constants";

export interface EmailCandidate {
  email: string;
  /** Provider that produced this raw value. */
  source: ProviderName;
  /** Discovery module within the provider (e.g. BBOT module name). */
  discoveryMethod?: string;
  sourceUrl?: string;
  scanId?: string;
  discoveredAt?: string;

  verificationStatus: VerificationStatus;
  verificationMethod: VerificationMethod;
  verifiedAt?: Date;
  /** Set by the verification pass; drives verification_expires_at. */
  hasVerificationExpiry?: boolean;

  mxValid?: boolean;
  smtpValid?: boolean;
  catchAll?: boolean;
  disposable?: boolean;

  /** Present only when the provider returned a named person. */
  contact?: {
    name?: string;
    firstName?: string;
    lastName?: string;
    title?: string;
    roleCategory?: RoleCategory;
    linkedinUrl?: string;
  };
}

export type ProviderOutcome =
  | { kind: "ok"; candidates: EmailCandidate[]; costCredits?: number; notes?: string }
  /**
   * The provider ran but could not help (no match, catch-all domain, filtered
   * results). The waterfall proceeds to the next provider WITHOUT penalty.
   */
  | { kind: "no_result"; notes?: string }
  /** Missing configuration (no API key, no binary). Provider is disabled. */
  | { kind: "disabled"; reason: string }
  /** Rate limited. The waterfall may proceed, and cooldown is applied. */
  | { kind: "rate_limited"; retryAfterSeconds?: number; notes?: string }
  /** Auth rejected. Disables the provider for the cooldown window. */
  | { kind: "unauthorized"; notes?: string }
  /** Provider failure. Never fatal to the crawl — move on to the next rung. */
  | { kind: "error"; category: ProviderErrorCategory; notes?: string };

export type ProviderErrorCategory =
  | "timeout"
  | "network"
  | "rate_limited"
  | "unauthorized"
  | "bad_response"
  | "not_installed"
  | "unknown";

export interface DiscoveryProvider {
  readonly name: Exclude<ProviderName, "NONE" | "PATTERN">;
  /** False when required configuration is absent. Never throws for a missing key. */
  isEnabled(): boolean;
  discover(input: ProviderRunInput): Promise<ProviderOutcome>;
}

export interface VerificationProvider {
  readonly name: Exclude<ProviderName, "NONE" | "PATTERN">;
  isEnabled(): boolean;
  verify(input: ProviderRunInput & { emails: string[] }): Promise<ProviderOutcome>;
}

export interface ProviderRunInput {
  domain: string;
  companyName: string;
  /** Learned domain pattern, if a verified address already established one. */
  knownPattern?: string | null;
  /** Names to resolve, when a provider is person-shaped (Apollo/Prospeo). */
  people?: Array<{ fullName?: string; firstName?: string; lastName?: string; title?: string; linkedinUrl?: string }>;
  signal?: AbortSignal;
}

export function candidateHasVerdict(candidate: EmailCandidate, status: VerificationStatus): boolean {
  return candidate.verificationStatus === status;
}