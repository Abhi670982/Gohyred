/**
 * Startup Radar — Discovery Engine Types
 *
 * Defines the abstractions for independent startup discovery sources,
 * candidate normalization, deduplication, and batch persistence.
 */

import type { DiscoveryCandidateStatus, DiscoveryBatchStatus } from "@prisma/client";

/** Raw item emitted directly by an external discovery source. */
export interface RawDiscoveryItem {
  name: string;
  website?: string | null;
  domain?: string | null;
  sourceUrl?: string | null;
  externalSourceId?: string | null;
  city?: string | null;
  area?: string | null;
  address?: string | null;
  sector?: string | null;
  description?: string | null;
  logoUrl?: string | null;
  rawMetadata?: Record<string, any>;
  confidence?: number;
}

/** Clean, normalized candidate ready for deduplication and matching. */
export interface NormalizedCandidate {
  rawName: string;
  normalizedName: string;
  rawWebsite: string | null;
  normalizedDomain: string | null;
  source: string;
  sourceUrl: string | null;
  externalSourceId: string | null;
  city: string | null;
  area: string | null;
  address?: string | null;
  sector: string | null;
  description: string | null;
  logoUrl: string | null;
  rawMetadata?: Record<string, any>;
  discoveryConfidence: number;
}

/** Candidate match decision against the database. */
export type MatchDecision =
  | { type: "EXACT_DOMAIN_MATCH"; startupId: string; domain: string }
  | { type: "EXTERNAL_ID_MATCH"; startupId: string; externalId: string }
  | { type: "AMBIGUOUS_NAME_MATCH"; startupId: string; reason: string }
  | { type: "UNIQUE_NEW_STARTUP" }
  | { type: "INTRA_BATCH_DUPLICATE"; originalIndex: number };

export interface ProcessedCandidate {
  candidate: NormalizedCandidate;
  decision: MatchDecision;
  status: DiscoveryCandidateStatus;
  needsReviewReason?: string | null;
  matchedStartupId?: string | null;
}

/** Execution input parameters for a discovery run. */
export interface DiscoveryInput {
  limit?: number;
  tags?: string[];
  forceRefresh?: boolean;
  dryRun?: boolean;
}

/** Abstract interface that every independent discovery source must implement. */
export interface StartupDiscoverySource {
  id: string;
  name: string;
  description: string;
  discover(input?: DiscoveryInput): Promise<RawDiscoveryItem[]>;
}

/** Per-run Data Quality metrics across discovered candidates. */
export interface DiscoveryDataQualityMetrics {
  websitePresent: number;
  addressPresent: number;
  websiteAndAddress: number;
  neitherWebsiteNorAddress: number;
  websiteOnly: number;
  addressOnly: number;
  both: number;
  neither: number;
  websitePresentPct: number;
  addressPresentPct: number;
  bothPct: number;
  neitherPct: number;
}

/** Summary metrics returned after a discovery batch execution. */
export interface DiscoveryBatchSummary {
  batchId: string;
  source: string;
  sourceName: string;
  status: DiscoveryBatchStatus;
  dryRun?: boolean;
  totalDiscovered: number;
  totalNormalized: number;
  totalDuplicates: number;
  totalMatched: number;
  totalPromoted: number;
  totalNeedsReview: number;
  totalFailed: number;
  durationMs: number;
  dataQuality: DiscoveryDataQualityMetrics;
  errorMessage?: string | null;
}

