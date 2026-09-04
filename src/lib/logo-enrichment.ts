/**
 * Company Logo Enrichment — centralized, company-level logo pipeline.
 *
 * Single source of truth for company logos: the `company_logos` table holds
 * ONE row per normalized company name, reused by the Jobs Page (via
 * `jobs.companyLogo` propagation) and Startup Radar (via `startups.logoUrl`).
 *
 * Architecture:
 *   - Crawler pipeline marks companies as `pending` (cheap, batched) and
 *     continues — never waits for logo work.
 *   - A separate batch runner (script + GitHub Actions cron) processes small
 *     batches with bounded concurrency: discover → validate → upload to
 *     Cloudinary → store URL → propagate to jobs/startups.
 *   - Verified logos are never re-fetched; failed rows wait a 7-day cooldown.
 *
 * Discovery order (all candidates validated before acceptance):
 *   1. Existing stored logo (job.companyLogo / startup.logoUrl) — already trusted
 *   2. Official website icon: HTML <link rel="icon|apple-touch-icon">, then
 *      /favicon.ico, then /apple-touch-icon.png
 *
 * Domains are derived from startup records, the careers Company table, or the
 * job apply/source URL hostname (careers. subdomains stripped). Hosts that are
 * known ATS/aggregator domains are never treated as a company's website.
 *
 * No Google Images, no image search, no blind URL construction.
 */

import { prisma } from "@/lib/prisma";
import cloudinary from "@/lib/cloudinary";
import * as cheerio from "cheerio";
import { normalizeCompanyName } from "@/lib/startup-radar/company-normalizer";
import { getActiveJobWhereClause } from "@/lib/job-freshness";

// ── Tunables ────────────────────────────────────────────────────────────────

/** Failed rows are only retried after this cooldown (7 days). */
export const FAILED_RETRY_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
/** Reasonable image size window — rejects error pages & huge files. */
const MIN_LOGO_BYTES = 64;
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8000;
const CLOUDINARY_FOLDER = "gohyred-company-logos";

export type LogoStatus = "pending" | "verified" | "failed";
export type LogoSource = "stored" | "website-icon";

/**
 * Hosts that host job postings for many companies — their favicon is NOT the
 * company's logo, so URLs pointing at them are never used as a company domain.
 */
const ATS_HOST_BLOCKLIST = new Set([
  "greenhouse.io", "lever.co", "workday.com", "myworkdayjobs.com", "icims.com",
  "smartrecruiters.com", "jazzhr.com", "bamboohr.com", "ashbyhq.com",
  "recruitee.com", "teamtailor.com", "comeet.co", "pinpointhq.com",
  "jobvite.com", "taleo.net", "oraclecloud.com", "successfactors.com",
  "adp.com", "workable.com", "indeed.com", "linkedin.com", "naukri.com",
  "wellfound.com", "internshala.com", "foundit.in", "remotive.com",
  "weworkremotely.com", "remoteok.com", "glassdoor.com", "apify.com",
]);

/** True when `host` is exactly a blocked host or a subdomain of one. */
function isBlockedHost(host: string): boolean {
  for (const blocked of ATS_HOST_BLOCKLIST) {
    if (host === blocked || host.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

export interface PendingCompany {
  name: string;
  normalizedName: string;
}

export interface EnrichLogoBatchResult {
  due: number;
  verified: number;
  failed: number;
  jobsUpdated: number;
  startupsUpdated: number;
  cacheInvalidated: boolean;
  errors: number;
}

// ── Registry maintenance ────────────────────────────────────────────────────

/**
 * Mark companies for logo enrichment. Idempotent + cheap (2 batched queries):
 *   - verified rows → no-op (never re-enrich)
 *   - pending rows   → no-op (already queued)
 *   - failed rows    → left as-is; the batch runner picks them up once the
 *                      retry cooldown has elapsed (no write needed here)
 *   - missing rows   → created as `pending`
 *
 * Called from the job crawl pipeline and startup enrichment with the batch's
 * unique companies — O(unique companies) DB queries, not O(jobs).
 */
export async function markCompanyLogoPending(companies: PendingCompany[]): Promise<number> {
  if (!companies || companies.length === 0) return 0;

  // Dedupe by normalized name in memory (display name: first seen wins)
  const unique = new Map<string, string>();
  for (const c of companies) {
    const nc = c.normalizedName || normalizeCompanyName(c.name);
    if (!nc) continue;
    if (!unique.has(nc)) unique.set(nc, c.name);
  }
  if (unique.size === 0) return 0;

  const existing = await prisma.companyLogo.findMany({
    where: { normalizedCompany: { in: Array.from(unique.keys()) } },
    select: { normalizedCompany: true },
  });
  const known = new Set(existing.map((e) => e.normalizedCompany));

  const toCreate = Array.from(unique.entries())
    .filter(([nc]) => !known.has(nc))
    .map(([nc, name]) => ({
      normalizedCompany: nc,
      companyName: name,
      logoStatus: "pending" as const,
    }));

  if (toCreate.length === 0) return 0;

  const created = await prisma.companyLogo.createMany({ data: toCreate, skipDuplicates: true });
  return created.count;
}

/**
 * Seed the registry from existing data — used by the backfill runner so
 * historical companies (Startup Radar first, then active Jobs) are enriched
 * gradually without blocking deployment. Idempotent.
 */
export async function ensureCompanyLogoRegistry(): Promise<number> {
  const companies = new Map<string, string>();

  // Every distinct normalized company among ACTIVE jobs
  const activeClause = getActiveJobWhereClause();
  const groups = await prisma.job.groupBy({
    by: ["normalizedCompany"],
    where: { ...activeClause, normalizedCompany: { not: null } },
  });
  const normalizedSet = new Set(
    groups.map((g) => g.normalizedCompany).filter((nc): nc is string => Boolean(nc))
  );

  if (normalizedSet.size > 0) {
    // Best-effort display names: first active job per company (ordered by freshness)
    const samples = await prisma.job.findMany({
      where: { ...activeClause, normalizedCompany: { in: Array.from(normalizedSet) } },
      select: { normalizedCompany: true, company: true },
      orderBy: { fetchedAt: "desc" },
      take: normalizedSet.size,
    });
    for (const j of samples) {
      if (j.normalizedCompany && !companies.has(j.normalizedCompany)) {
        companies.set(j.normalizedCompany, j.company);
      }
    }
    for (const nc of normalizedSet) {
      if (!companies.has(nc)) companies.set(nc, nc);
    }
  }

  // Every Startup Radar company (may exist without active jobs)
  const startups = await prisma.startup.findMany({ select: { name: true } });
  for (const s of startups) {
    const nc = normalizeCompanyName(s.name);
    if (nc && !companies.has(nc)) companies.set(nc, s.name);
  }

  const created = await markCompanyLogoPending(
    Array.from(companies.entries()).map(([nc, name]) => ({ name, normalizedName: nc }))
  );
  if (created > 0) console.log(`[Logo Enrichment] Registry seeded: ${created} companies marked pending.`);
  return created;
}

// ── Logo discovery & validation ─────────────────────────────────────────────

interface ValidatedLogo {
  url: string;
  source: LogoSource;
}

/** Lightweight HTTP validation: 2xx, image content-type, sane size. */
async function validateImageUrl(url: string): Promise<ValidatedLogo | null> {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; GohyredLogoBot/1.0)",
        Accept: "image/*",
      },
    });
    if (!res.ok) return null;

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!contentType.startsWith("image/")) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < MIN_LOGO_BYTES || buf.length > MAX_LOGO_BYTES) return null;

    return { url, source: "website-icon" };
  } catch {
    return null;
  }
}

/** Fetch an HTML page (bounded) for icon-link discovery. */
async function fetchHtmlSnippet(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; GohyredLogoBot/1.0)",
        Accept: "text/html",
      },
    });
    if (!res.ok) return null;
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("text/html")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 64 || buf.length > 600_000) return null; // error page / too big
    return buf.toString("utf8");
  } catch {
    return null;
  }
}

/**
 * Find the site's declared icon via HTML <link> tags, then known file paths.
 * `https://<domain>/` HTML is parsed with cheerio (cheap, single fetch).
 */
export async function findWebsiteIcon(domain: string): Promise<string | null> {
  const html = await fetchHtmlSnippet(`https://${domain}/`);
  if (html) {
    const $ = cheerio.load(html);
    const hrefs: string[] = [];
    $('link[rel~="icon"], link[rel~="shortcut icon"], link[rel~="apple-touch-icon"]').each((_, el) => {
      const href = $(el).attr("href");
      if (href) hrefs.push(href);
    });
    for (const href of hrefs) {
      try {
        const abs = new URL(href, `https://${domain}/`).toString();
        const valid = await validateImageUrl(abs);
        if (valid) return valid.url;
      } catch {
        // malformed href — skip
      }
    }
  }

  // Fallbacks: conventional file paths.
  const favicon = await validateImageUrl(`https://${domain}/favicon.ico`);
  if (favicon) return favicon.url;
  const appleTouch = await validateImageUrl(`https://${domain}/apple-touch-icon.png`);
  if (appleTouch) return appleTouch.url;

  return null;
}

/** Common "careers." subdomain prefixes stripped to reach the company domain. */
const SUBDOMAIN_PREFIXES = ["careers", "www", "job", "jobs", "workat", "hiring", "hr", "my", "join", "work", "talent"];

function extractDomain(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`)
      .hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Derive a company's website domain from a job URL hostname.
 * Strips common career-site subdomains and rejects ATS/portal hosts entirely.
 */
function deriveCompanyDomain(url: string | null): string | null {
  let host = extractDomain(url);
  if (!host) return null;
  for (const prefix of SUBDOMAIN_PREFIXES) {
    if (host.startsWith(`${prefix}.`)) {
      host = host.slice(prefix.length + 1);
      break;
    }
  }
  if (isBlockedHost(host)) return null;
  return host;
}

/** Discovery candidates in priority order — all validated before acceptance. */
async function discoverLogo(opts: {
  existingLogoUrl: string | null;
  domain: string | null;
}): Promise<ValidatedLogo | null> {
  const { existingLogoUrl, domain } = opts;

  // 1. Existing stored logo (came with a job posting or a prior sync) — trusted.
  if (existingLogoUrl && /^https?:\/\//i.test(existingLogoUrl)) {
    const valid = await validateImageUrl(existingLogoUrl);
    if (valid) return valid;
  }

  // 2. Official website icon (requires a domain).
  if (domain) {
    const iconUrl = await findWebsiteIcon(domain);
    if (iconUrl) return { url: iconUrl, source: "website-icon" };
  }

  return null;
}

// ── Cloudinary storage ──────────────────────────────────────────────────────

function slugify(normalizedCompany: string): string {
  const slug = normalizedCompany.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug || "unknown";
}

/** Upload validated logo bytes to Cloudinary with a stable public_id (dedupe). */
async function uploadLogoToCloudinary(
  bytes: Buffer,
  contentType: string,
  normalizedCompany: string
): Promise<string> {
  const publicId = slugify(normalizedCompany);
  const result = await new Promise<any>((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          folder: CLOUDINARY_FOLDER,
          public_id: publicId,
          resource_type: "image",
          transformation: [{ width: 400, height: 400, crop: "limit" }],
        },
        (error, uploadResult) => {
          if (error) reject(error);
          else resolve(uploadResult);
        }
      )
      .end(bytes);
  });
  return result.secure_url;
}

// ── Per-company enrichment ──────────────────────────────────────────────────

interface EnrichContext {
  /** normalizedCompany → existing trusted job logo (first active job with one). */
  jobLogoByCompany: Map<string, string>;
  /** normalizedCompany → company domain derived from job URLs / career sites. */
  domainByCompany: Map<string, string>;
  /** normalizedCompany → startup lookup (domain / existing logo / matched ids). */
  startupByCompany: Map<string, { website: string | null; domain: string | null; logoUrl: string | null; ids: string[] }>;
}

async function enrichCompany(
  row: { id: string; normalizedCompany: string; companyName: string; logoUrl: string | null },
  ctx: EnrichContext
): Promise<{ verified: boolean; jobsUpdated: number; startupsUpdated: number; error?: string }> {
  const existingLogoUrl =
    row.logoUrl || ctx.jobLogoByCompany.get(row.normalizedCompany) ||
    ctx.startupByCompany.get(row.normalizedCompany)?.logoUrl || null;

  const domain = ctx.domainByCompany.get(row.normalizedCompany) || null;

  const discovered = await discoverLogo({ existingLogoUrl, domain });
  if (!discovered) {
    return { verified: false, jobsUpdated: 0, startupsUpdated: 0, error: "no valid logo candidate found" };
  }

  // Download bytes for Cloudinary (second fetch — first one was validation-only;
  // cached by most CDNs, cheap and keeps validation separate from upload).
  const res = await fetch(discovered.url, {
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { "User-Agent": "Mozilla/5.0 (compatible; GohyredLogoBot/1.0)", Accept: "image/*" },
  });
  if (!res.ok) {
    return { verified: false, jobsUpdated: 0, startupsUpdated: 0, error: `fetch failed (${res.status})` };
  }
  const contentType = (res.headers.get("content-type") || "image/png").toLowerCase().split(";")[0];
  const bytes = Buffer.from(await res.arrayBuffer());

  const secureUrl = await uploadLogoToCloudinary(bytes, contentType, row.normalizedCompany);

  await prisma.companyLogo.update({
    where: { id: row.id },
    data: {
      logoUrl: secureUrl,
      logoSource: discovered.source,
      logoStatus: "verified",
      logoFetchedAt: new Date(),
      lastAttemptAt: new Date(),
      error: null,
    },
  });

  // ── Propagate the SAME logo everywhere ──
  // Jobs Page: every job of this company (overwrite — verified URL is authoritative).
  const jobs = await prisma.job.updateMany({
    where: { normalizedCompany: row.normalizedCompany },
    data: { companyLogo: secureUrl },
  });

  // Startup Radar: any startup matching this normalized company name.
  let startupsUpdated = 0;
  const matchedStartups = ctx.startupByCompany.get(row.normalizedCompany);
  if (matchedStartups && matchedStartups.ids.length > 0) {
    const matched = await prisma.startup.updateMany({
      where: { id: { in: matchedStartups.ids } },
      data: { logoUrl: secureUrl },
    });
    startupsUpdated = matched.count;
  }

  return { verified: true, jobsUpdated: jobs.count, startupsUpdated };
}

// ── Batch processing ────────────────────────────────────────────────────────

/**
 * Process a bounded batch of companies due for logo enrichment.
 *
 * Performance: O(3) queries + O(concurrency) network fetches for the batch —
 * no N+1 job queries, no per-marker work, no blocking of the crawler.
 */
export async function enrichLogoBatch(opts: {
  limit?: number;
  concurrency?: number;
  dryRun?: boolean;
}): Promise<EnrichLogoBatchResult> {
  const limit = Math.max(1, Math.min(opts.limit ?? 20, 100));
  const concurrency = Math.max(1, Math.min(opts.concurrency ?? 4, 8));
  const dryRun = opts.dryRun ?? false;

  const result: EnrichLogoBatchResult = {
    due: 0, verified: 0, failed: 0, jobsUpdated: 0, startupsUpdated: 0,
    cacheInvalidated: false, errors: 0,
  };

  const cooldownCutoff = new Date(Date.now() - FAILED_RETRY_COOLDOWN_MS);
  // Fetch a wider candidate pool so Startup Radar companies can be prioritized
  // (they are created in the same batch as the rest, so createdAt ordering alone
  // does not distinguish them).
  const candidates = await prisma.companyLogo.findMany({
    where: {
      OR: [
        { logoStatus: "pending" },
        { logoStatus: "failed", lastAttemptAt: { lt: cooldownCutoff } },
      ],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: Math.min(limit * 5, 300),
  });

  if (candidates.length === 0) return result;

  // Load startup context once — doubles as the Radar-priority lookup.
  const startups = await prisma.startup.findMany({
    select: { id: true, name: true, website: true, domain: true, logoUrl: true },
  });
  const startupByCompany = new Map<string, { website: string | null; domain: string | null; logoUrl: string | null; ids: string[] }>();
  for (const s of startups) {
    const nc = normalizeCompanyName(s.name);
    if (!nc) continue;
    const existing = startupByCompany.get(nc);
    if (existing) {
      existing.ids.push(s.id);
    } else {
      startupByCompany.set(nc, { website: s.website, domain: s.domain, logoUrl: s.logoUrl, ids: [s.id] });
    }
  }

  // Prioritize companies that appear on Startup Radar, then the rest.
  const startupNames = new Set(startupByCompany.keys());
  const radarDue = candidates.filter((c) => startupNames.has(c.normalizedCompany));
  const otherDue = candidates.filter((c) => !startupNames.has(c.normalizedCompany));
  const due = [...radarDue, ...otherDue].slice(0, limit);

  result.due = due.length;

  const normals = due.map((d) => d.normalizedCompany);

  // Batch context: trusted job logos + job-URL domains (1 query).
  const jobLogos = await prisma.job.findMany({
    where: { normalizedCompany: { in: normals } },
    select: { normalizedCompany: true, companyLogo: true, applyUrl: true, sourceUrl: true },
    orderBy: { fetchedAt: "desc" },
    take: normals.length * 10,
  });
  const jobLogoByCompany = new Map<string, string>();
  const jobDomainByCompany = new Map<string, string>();
  for (const j of jobLogos) {
    if (!j.normalizedCompany) continue;
    if (!jobLogoByCompany.has(j.normalizedCompany) && j.companyLogo && /^https?:\/\//i.test(j.companyLogo)) {
      jobLogoByCompany.set(j.normalizedCompany, j.companyLogo);
    }
    if (!jobDomainByCompany.has(j.normalizedCompany)) {
      const domain = deriveCompanyDomain(j.applyUrl) || deriveCompanyDomain(j.sourceUrl);
      if (domain) jobDomainByCompany.set(j.normalizedCompany, domain);
    }
  }

  // Careers Company table domains (career crawls know the official career site).
  const careerCompanies = await prisma.company.findMany({ select: { name: true, careerUrl: true } });
  for (const c of careerCompanies) {
    const nc = normalizeCompanyName(c.name);
    if (!nc || jobDomainByCompany.has(nc)) continue;
    const domain = deriveCompanyDomain(c.careerUrl);
    if (domain) jobDomainByCompany.set(nc, domain);
  }

  const domainByCompany = new Map<string, string>();
  for (const nc of normals) {
    const startup = startupByCompany.get(nc);
    const domain =
      startup?.domain ||
      (startup?.website ? extractDomain(startup.website) : null) ||
      jobDomainByCompany.get(nc) ||
      null;
    if (domain) domainByCompany.set(nc, domain);
  }

  const ctx: EnrichContext = { jobLogoByCompany, domainByCompany, startupByCompany };

  // Bounded-concurrency worker pool over the batch.
  let cursor = 0;
  const worker = async () => {
    while (cursor < due.length) {
      const index = cursor++;
      const row = due[index];
      if (dryRun) {
        const startup = ctx.startupByCompany.get(row.normalizedCompany);
        const existingLogoUrl =
          row.logoUrl || ctx.jobLogoByCompany.get(row.normalizedCompany) ||
          startup?.logoUrl || null;
        const domain = ctx.domainByCompany.get(row.normalizedCompany) || null;
        const discovered = await discoverLogo({ existingLogoUrl, domain });
        if (discovered) result.verified++;
        else result.failed++;
        console.log(`[Logo Dry-Run] ${row.companyName} → ${discovered ? discovered.url : "NO CANDIDATE"}`);
        continue;
      }

      try {
        const outcome = await enrichCompany(row, ctx);
        if (outcome.verified) {
          result.verified++;
          result.jobsUpdated += outcome.jobsUpdated;
          result.startupsUpdated += outcome.startupsUpdated;
          console.log(
            `[Logo Enrichment] ✅ ${row.companyName} → ${row.logoUrl ? "stored" : "discovered"} (jobs: ${outcome.jobsUpdated}, startups: ${outcome.startupsUpdated})`
          );
        } else {
          result.failed++;
          await prisma.companyLogo.update({
            where: { id: row.id },
            data: { logoStatus: "failed", lastAttemptAt: new Date(), error: (outcome.error || "failed").slice(0, 500) },
          });
          console.log(`[Logo Enrichment] ❌ ${row.companyName}: ${outcome.error}`);
        }
      } catch (err: any) {
        result.errors++;
        result.failed++;
        try {
          await prisma.companyLogo.update({
            where: { id: row.id },
            data: { logoStatus: "failed", lastAttemptAt: new Date(), error: String(err?.message || err).slice(0, 500) },
          });
        } catch { /* row may be gone — non-fatal */ }
        console.warn(`[Logo Enrichment] ⚠️ ${row.companyName} error: ${err?.message || err}`);
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  // Invalidate caches ONCE so Jobs Page + Startup Radar pick up the logos.
  if (!dryRun && (result.jobsUpdated > 0 || result.startupsUpdated > 0)) {
    try {
      const { bumpJobsVersion } = await import("@/lib/jobs-cache");
      await bumpJobsVersion();
      const { invalidateStartupRadarCache } = await import("@/lib/startup-radar/cache");
      await invalidateStartupRadarCache();
      result.cacheInvalidated = true;
    } catch (cacheErr: any) {
      console.warn(`[Logo Enrichment] Cache invalidation failed: ${cacheErr.message}`);
    }
  }

  console.log(
    `[Logo Enrichment] Batch complete: ${result.verified} verified, ${result.failed} failed, ` +
    `${result.errors} errors, jobs updated: ${result.jobsUpdated}, startups updated: ${result.startupsUpdated}`
  );

  return result;
}