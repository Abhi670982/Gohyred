/**
 * Startup Radar — Official Domain Resolution & Verification (Phase 5C)
 *
 * Enriches website-less Startup records with an official, verified company domain
 * so that Phase 5 location enrichment can subsequently use the company's own website.
 *
 * SAFETY INVARIANTS:
 * 1. NEVER guess domains from company name (no blind .com / .in extrapolation).
 * 2. Separate candidate discovery from candidate verification.
 * 3. Candidate domains must pass HTTP reachability, parked-domain screening,
 *    and multi-signal company identity verification (page title, JSON-LD, brand tokens).
 * 4. Ambiguous candidates (>1 plausible domain) are flagged as AMBIGUOUS_OFFICIAL_DOMAIN
 *    and routed to Admin Review instead of auto-promoting.
 * 5. Bounded database queries with strict SELECT projections (no N+1).
 * 6. Tiered L1 + L2 Redis caching for domain verification results.
 * 7. Verified website != verified physical location (coordinates are NEVER created here).
 */

import { load } from "cheerio";
import { prisma } from "@/lib/prisma";
import { getRedisClient } from "../redis";
import { significantCompanyTokens } from "./address";
import { rootDomainOf, sanitizeExternalUrl } from "./url-safety";
import { BLOCKED_DOMAINS, CANONICAL_DOMAINS } from "./company-domains";
import { curatedCandidateDomains, searchCandidateHosts } from "./website-discovery";

// ── Types ─────────────────────────────────────────────────────────────────

export type DomainVerificationStatus =
  | "VERIFIED"
  | "NO_DOMAIN_CANDIDATE"
  | "DOMAIN_UNREACHABLE"
  | "DOMAIN_SUSPICIOUS"
  | "DOMAIN_UNRELATED"
  | "AMBIGUOUS_DOMAIN"
  | "VERIFICATION_INSUFFICIENT"
  | "NEEDS_ADMIN_REVIEW";

export interface DomainCandidateEvidence {
  source: "DISCOVERY_CANDIDATE" | "CURATED_MAPPING" | "ECOSYSTEM_METADATA" | "CONTROLLED_SEARCH";
  candidateUrl: string;
  normalizedDomain: string;
  httpStatus?: number;
  title?: string;
  jsonLdName?: string;
  overlapTokens: string[];
  isParked: boolean;
  isPlatformBlocked: boolean;
  evidenceNotes: string[];
  confidence: number;
}

export interface DomainResolutionResult {
  startupId: string;
  startupName: string;
  status: DomainVerificationStatus;
  verifiedWebsite: string | null;
  verifiedDomain: string | null;
  candidates: DomainCandidateEvidence[];
  selectedEvidence: DomainCandidateEvidence | null;
  rejectionReason: string | null;
  appliedUpdate: boolean;
}

export interface DomainResolutionBatchSummary {
  dryRun: boolean;
  totalProcessed: number;
  totalCandidatesFound: number;
  totalVerified: number;
  totalRejected: number;
  totalAmbiguous: number;
  totalUnreachable: number;
  totalSuspicious: number;
  totalNoCandidate: number;
  dbSelectCount: number;
  dbWriteCount: number;
  redisHits: number;
  redisMisses: number;
  externalRequests: number;
  durationMs: number;
  results: DomainResolutionResult[];
}

export interface DomainResolutionBatchOptions {
  limit?: number;
  dryRun?: boolean;
  startupIds?: string[];
}

// ── Tuning & Constants ────────────────────────────────────────────────────

const FETCH_TIMEOUT_MS = 6000;
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 GoHyredStartupRadar/1.0";

const L1_DOMAIN_CACHE = new Map<string, { verified: boolean; data: any; expiresAt: number }>();
const L1_TTL_MS = 30 * 60 * 1000; // 30 minutes
const REDIS_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

// ── Helpers ───────────────────────────────────────────────────────────────

function cleanDomain(raw: string): string {
  return raw.toLowerCase().trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
}

function isParkedDomainText(html: string): boolean {
  return /domain for sale|buy this domain|godaddy|dan\.com|sedo|namecheap parking|hugedomains|parked domain|afternic|domainnamesales/i.test(
    html
  );
}

// ── Bounded HTTP Fetcher ──────────────────────────────────────────────────

async function fetchCandidateHomepage(
  url: string
): Promise<{ text: string | null; status: number; finalUrl: string | null }> {
  const safe = await sanitizeExternalUrl(url);
  if (!safe) return { text: null, status: 0, finalUrl: null };

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const res = await fetch(safe, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/json;q=0.9",
      },
      redirect: "follow",
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      return { text: null, status: res.status, finalUrl: res.url };
    }

    const text = await res.text();
    return {
      text: text.slice(0, MAX_BODY_BYTES),
      status: res.status,
      finalUrl: res.url,
    };
  } catch {
    return { text: null, status: 0, finalUrl: null };
  }
}

// ── Domain Candidate Verifier ─────────────────────────────────────────────

export async function verifyDomainCandidate(
  candidateDomain: string,
  companyName: string,
  source: DomainCandidateEvidence["source"],
  metrics?: { redisHits: number; redisMisses: number; externalRequests: number }
): Promise<DomainCandidateEvidence> {
  const normDomain = cleanDomain(candidateDomain);
  const candidateUrl = `https://${normDomain}`;
  const tokens = significantCompanyTokens(companyName);

  const evidence: DomainCandidateEvidence = {
    source,
    candidateUrl,
    normalizedDomain: normDomain,
    overlapTokens: [],
    isParked: false,
    isPlatformBlocked: false,
    evidenceNotes: [],
    confidence: 0,
  };

  if (!normDomain || normDomain.includes(" ")) {
    evidence.evidenceNotes.push("Invalid domain format");
    return evidence;
  }

  // 1. Platform / Aggregator Blocklist Check
  if (BLOCKED_DOMAINS.has(normDomain) || [...BLOCKED_DOMAINS].some((b) => normDomain.endsWith(`.${b}`))) {
    evidence.isPlatformBlocked = true;
    evidence.evidenceNotes.push("Domain matches blocked aggregator/platform/social host");
    return evidence;
  }

  // 2. Cache Check (L1 then L2 Redis)
  const l1 = L1_DOMAIN_CACHE.get(normDomain);
  if (l1 && l1.expiresAt > Date.now()) {
    if (metrics) metrics.redisHits++;
    return l1.data;
  }

  const redis = getRedisClient();
  const redisKey = `startup_radar:domain_verify:v1:${normDomain}`;
  if (redis) {
    try {
      const cached = await redis.get(redisKey);
      if (cached) {
        if (metrics) metrics.redisHits++;
        const parsed = JSON.parse(cached);
        L1_DOMAIN_CACHE.set(normDomain, { verified: parsed.confidence >= 0.7, data: parsed, expiresAt: Date.now() + L1_TTL_MS });
        return parsed;
      }
    } catch {}
  }
  if (metrics) metrics.redisMisses++;

  // 3. Live HTTP Fetch
  if (metrics) metrics.externalRequests++;
  const { text: html, status, finalUrl } = await fetchCandidateHomepage(candidateUrl);
  evidence.httpStatus = status;

  if (!html || status < 200 || status >= 400) {
    evidence.evidenceNotes.push(`HTTP reachability failed (Status: ${status || "Timeout/DNS/SSL"})`);
    return evidence;
  }

  // 4. Final Redirect Domain Consistency Check
  if (finalUrl) {
    const finalHost = cleanDomain(finalUrl);
    if (BLOCKED_DOMAINS.has(finalHost) || [...BLOCKED_DOMAINS].some((b) => finalHost.endsWith(`.${b}`))) {
      evidence.isPlatformBlocked = true;
      evidence.evidenceNotes.push(`Redirected to blocked platform: ${finalHost}`);
      return evidence;
    }
  }

  // 5. Parked Domain Check
  if (isParkedDomainText(html)) {
    evidence.isParked = true;
    evidence.evidenceNotes.push("Domain parking / sales lander detected");
    return evidence;
  }

  // 6. Multi-Signal Identity Verification
  const $ = load(html);
  const pageTitle = $("title").text().trim();
  const metaDesc = $('meta[name="description"]').attr("content")?.trim() || "";
  const h1Text = $("h1").text().trim();

  evidence.title = pageTitle;

  // Extract JSON-LD Organization name if present
  let jsonLdOrgName: string | null = null;
  const scripts = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  if (scripts) {
    for (const script of scripts) {
      try {
        const raw = script.replace(/<script[^>]*>|<\/script>/gi, "");
        const parsed = JSON.parse(raw);
        const nodes = Array.isArray(parsed) ? parsed : [parsed];
        for (const n of nodes) {
          if (n && (n["@type"] === "Organization" || n["@type"] === "Corporation" || n["@type"] === "LocalBusiness")) {
            if (typeof n.name === "string") {
              jsonLdOrgName = n.name.trim();
              break;
            }
          }
        }
      } catch {}
      if (jsonLdOrgName) break;
    }
  }
  evidence.jsonLdName = jsonLdOrgName || undefined;

  // Check Token Overlap
  const matchingTokens: string[] = [];
  const textCorpus = `${pageTitle} ${metaDesc} ${h1Text} ${jsonLdOrgName || ""}`.toLowerCase();

  for (const tok of tokens) {
    if (textCorpus.includes(tok) || normDomain.includes(tok)) {
      matchingTokens.push(tok);
    }
  }
  evidence.overlapTokens = matchingTokens;

  // Scoring Logic
  let score = 0;
  if (source === "CURATED_MAPPING") {
    score += 0.5;
    evidence.evidenceNotes.push("Curated directory mapping");
  } else if (source === "DISCOVERY_CANDIDATE" || source === "ECOSYSTEM_METADATA") {
    score += 0.4;
    evidence.evidenceNotes.push("Official source/candidate metadata");
  }

  if (jsonLdOrgName && tokens.some((t) => jsonLdOrgName!.toLowerCase().includes(t))) {
    score += 0.35;
    evidence.evidenceNotes.push(`JSON-LD Organization match: "${jsonLdOrgName}"`);
  }

  if (pageTitle && tokens.some((t) => pageTitle.toLowerCase().includes(t))) {
    score += 0.3;
    evidence.evidenceNotes.push(`Page title token match: "${pageTitle.slice(0, 60)}"`);
  }

  if (normDomain.includes(tokens.join("")) || tokens.every((t) => normDomain.includes(t))) {
    score += 0.25;
    evidence.evidenceNotes.push("Strong domain-slug match");
  }

  if (h1Text && tokens.some((t) => h1Text.toLowerCase().includes(t))) {
    score += 0.15;
    evidence.evidenceNotes.push("Primary H1 brand match");
  }

  evidence.confidence = Math.min(1.0, score);

  // Store in L1 and Redis
  L1_DOMAIN_CACHE.set(normDomain, { verified: evidence.confidence >= 0.7, data: evidence, expiresAt: Date.now() + L1_TTL_MS });
  if (redis) {
    try {
      await redis.set(redisKey, JSON.stringify(evidence), "EX", REDIS_CACHE_TTL_SECONDS);
    } catch {}
  }

  return evidence;
}

// ── Candidate Collector for a Startup ─────────────────────────────────────

async function collectCandidateDomainsForStartup(
  startupId: string,
  startupName: string
): Promise<{ domain: string; source: DomainCandidateEvidence["source"] }[]> {
  const candidates: { domain: string; source: DomainCandidateEvidence["source"] }[] = [];
  const seenDomains = new Set<string>();

  const add = (raw: string | null | undefined, source: DomainCandidateEvidence["source"]) => {
    if (!raw) return;
    const d = cleanDomain(raw);
    if (d && !seenDomains.has(d) && !BLOCKED_DOMAINS.has(d)) {
      seenDomains.add(d);
      candidates.push({ domain: d, source });
    }
  };

  // 1. Curated / Known Mapping (Tier 1)
  const curated = curatedCandidateDomains(startupName);
  for (const c of curated) add(c, "CURATED_MAPPING");

  const canonical = CANONICAL_DOMAINS[startupName.toLowerCase().trim()];
  if (canonical) add(canonical, "CURATED_MAPPING");

  // 2. Existing Discovery Candidate Records (Tier 1/2)
  const dbCandidates = await prisma.startupDiscoveryCandidate.findMany({
    where: {
      AND: [
        {
          OR: [
            { matchedStartupId: startupId },
            { normalizedName: startupName.toLowerCase().trim() },
          ],
        },
        {
          OR: [
            { rawWebsite: { not: null } },
            { normalizedDomain: { not: null } },
          ],
        },
      ],
    },
    select: {
      rawWebsite: true,
      normalizedDomain: true,
      rawMetadata: true,
      source: true,
    },
    take: 5,
  });

  for (const dc of dbCandidates) {
    if (dc.normalizedDomain) add(dc.normalizedDomain, "DISCOVERY_CANDIDATE");
    if (dc.rawWebsite) add(dc.rawWebsite, "DISCOVERY_CANDIDATE");
    if (dc.rawMetadata && typeof dc.rawMetadata === "object") {
      const meta = dc.rawMetadata as Record<string, any>;
      if (meta.website) add(meta.website, "ECOSYSTEM_METADATA");
      if (meta.companyUrl) add(meta.companyUrl, "ECOSYSTEM_METADATA");
    }
  }

  // 3. Controlled Search Discovery (Tier 3)
  if (candidates.length === 0) {
    const query = `"${startupName}" official website`;
    const searchHosts = await searchCandidateHosts(query);
    for (const sh of searchHosts.slice(0, 3)) {
      add(sh, "CONTROLLED_SEARCH");
    }
  }

  return candidates;
}

// ── Single Startup Domain Resolution ──────────────────────────────────────

export async function resolveStartupOfficialDomain(
  startup: { id: string; name: string; website?: string | null; domain?: string | null },
  dryRun: boolean = true,
  metrics?: { redisHits: number; redisMisses: number; externalRequests: number; dbWriteCount: number }
): Promise<DomainResolutionResult> {
  // If startup already has a verified website, return immediately
  if (startup.website && startup.domain) {
    return {
      startupId: startup.id,
      startupName: startup.name,
      status: "VERIFIED",
      verifiedWebsite: startup.website,
      verifiedDomain: startup.domain,
      candidates: [],
      selectedEvidence: null,
      rejectionReason: null,
      appliedUpdate: false,
    };
  }

  const rawCandidates = await collectCandidateDomainsForStartup(startup.id, startup.name);

  if (rawCandidates.length === 0) {
    return {
      startupId: startup.id,
      startupName: startup.name,
      status: "NO_DOMAIN_CANDIDATE",
      verifiedWebsite: null,
      verifiedDomain: null,
      candidates: [],
      selectedEvidence: null,
      rejectionReason: "No candidate domain found in discovery records or curated sources",
      appliedUpdate: false,
    };
  }

  // Verify each candidate
  const verifiedCandidates: DomainCandidateEvidence[] = [];
  for (const rc of rawCandidates) {
    const evidence = await verifyDomainCandidate(rc.domain, startup.name, rc.source, metrics);
    verifiedCandidates.push(evidence);
  }

  // Filter high-confidence candidates (confidence >= 0.70)
  const passingCandidates = verifiedCandidates.filter((c) => c.confidence >= 0.70 && !c.isParked && !c.isPlatformBlocked);

  // Ambiguity Check
  if (passingCandidates.length > 1) {
    const topScore = passingCandidates[0].confidence;
    const closeMatches = passingCandidates.filter((c) => topScore - c.confidence < 0.15);
    if (closeMatches.length > 1) {
      if (!dryRun) {
        if (metrics) metrics.dbWriteCount++;
        await prisma.startup.update({
          where: { id: startup.id },
          data: { needsReviewReason: "AMBIGUOUS_OFFICIAL_DOMAIN" },
        });
      }
      return {
        startupId: startup.id,
        startupName: startup.name,
        status: "AMBIGUOUS_DOMAIN",
        verifiedWebsite: null,
        verifiedDomain: null,
        candidates: verifiedCandidates,
        selectedEvidence: null,
        rejectionReason: `Multiple plausible official domains detected: ${closeMatches.map((c) => c.normalizedDomain).join(", ")}`,
        appliedUpdate: !dryRun,
      };
    }
  }

  if (passingCandidates.length === 1) {
    const winner = passingCandidates[0];
    const verifiedUrl = `https://${winner.normalizedDomain}`;

    if (!dryRun) {
      if (metrics) metrics.dbWriteCount++;
      await prisma.startup.update({
        where: { id: startup.id },
        data: {
          website: verifiedUrl,
          domain: winner.normalizedDomain,
          isWebsiteReachable: true,
          websiteHttpCode: winner.httpStatus || 200,
          websiteTlsValid: true,
          websiteCheckedAt: new Date(),
          isSuspiciousWebsite: false,
          needsReviewReason: null,
        },
      });
    }

    return {
      startupId: startup.id,
      startupName: startup.name,
      status: "VERIFIED",
      verifiedWebsite: verifiedUrl,
      verifiedDomain: winner.normalizedDomain,
      candidates: verifiedCandidates,
      selectedEvidence: winner,
      rejectionReason: null,
      appliedUpdate: !dryRun,
    };
  }

  // Determine specific rejection category
  const unreachable = verifiedCandidates.some((c) => !c.httpStatus || c.httpStatus >= 400);
  const parked = verifiedCandidates.some((c) => c.isParked);
  const status: DomainVerificationStatus = parked
    ? "DOMAIN_SUSPICIOUS"
    : unreachable
    ? "DOMAIN_UNREACHABLE"
    : "VERIFICATION_INSUFFICIENT";

  return {
    startupId: startup.id,
    startupName: startup.name,
    status,
    verifiedWebsite: null,
    verifiedDomain: null,
    candidates: verifiedCandidates,
    selectedEvidence: null,
    rejectionReason: `Candidate domains failed verification (${status})`,
    appliedUpdate: false,
  };
}

// ── Batch Domain Resolution Runner ────────────────────────────────────────

export async function runDomainResolutionBatch(
  options: DomainResolutionBatchOptions = {}
): Promise<DomainResolutionBatchSummary> {
  const limit = options.limit || 10;
  const dryRun = options.dryRun !== false; // default true for safety
  const startMs = Date.now();

  const metrics = {
    redisHits: 0,
    redisMisses: 0,
    externalRequests: 0,
    dbSelectCount: 0,
    dbWriteCount: 0,
  };

  // 1. Fetch website-less startups with bounded query
  metrics.dbSelectCount++;
  const whereClause: any = {
    isDeleted: false,
    website: null,
    domain: null,
  };

  if (options.startupIds && options.startupIds.length > 0) {
    whereClause.id = { in: options.startupIds };
  }

  const startups = await prisma.startup.findMany({
    where: whereClause,
    take: limit,
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      website: true,
      domain: true,
    },
  });

  async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let cursor = 0;
    async function worker() {
      for (;;) {
        const i = cursor++;
        if (i >= items.length) return;
        out[i] = await fn(items[i]);
      }
    }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
    return out;
  }

  const results = await mapLimit(startups, 3, (startup) =>
    resolveStartupOfficialDomain(startup, dryRun, metrics)
  );

  const summary: DomainResolutionBatchSummary = {
    dryRun,
    totalProcessed: results.length,
    totalCandidatesFound: results.filter((r) => r.candidates.length > 0).length,
    totalVerified: results.filter((r) => r.status === "VERIFIED").length,
    totalRejected: results.filter(
      (r) => r.status === "DOMAIN_UNRELATED" || r.status === "VERIFICATION_INSUFFICIENT"
    ).length,
    totalAmbiguous: results.filter((r) => r.status === "AMBIGUOUS_DOMAIN").length,
    totalUnreachable: results.filter((r) => r.status === "DOMAIN_UNREACHABLE").length,
    totalSuspicious: results.filter((r) => r.status === "DOMAIN_SUSPICIOUS").length,
    totalNoCandidate: results.filter((r) => r.status === "NO_DOMAIN_CANDIDATE").length,
    dbSelectCount: metrics.dbSelectCount,
    dbWriteCount: metrics.dbWriteCount,
    redisHits: metrics.redisHits,
    redisMisses: metrics.redisMisses,
    externalRequests: metrics.externalRequests,
    durationMs: Date.now() - startMs,
    results,
  };

  return summary;
}
