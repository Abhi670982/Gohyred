/**
 * Startup Radar — Company website location discovery
 *
 * For an unresolved company, inspect ONLY a bounded set of highly relevant
 * pages on the company's OFFICIAL website and extract physical office
 * addresses. Structured data (JSON-LD Organization → PostalAddress) is used
 * first; conservative HTML heuristics second. Search snippets are never used
 * as evidence — a search is used solely to DISCOVER the official domain, and
 * every address must then be verified on that official site.
 *
 * OFFICIAL-DOMAIN DISCOVERY (Phase 1 of the rollout spec), in priority order:
 *   1. knownWebsite  — an already trusted website/domain (DB-stored)
 *   2. career URLs   — the company's OWN job posting URLs (applyUrl/sourceUrl)
 *        a. direct company hosts  (careers.roblox.com → roblox.com)
 *        b. ATS platforms         (job-boards.greenhouse.io/<slug> → <slug>.com)
 *   3. curated map   — hand-verified domains for well-known companies
 *   4. search        — SerpAPI `engine=google` (keys already used by the job
 *                      crawlers) with DuckDuckGo HTML as a fallback
 * Every non-trusted candidate is VERIFIED before use (host-token overlap,
 * homepage <title>, JSON-LD Organization name) — a look-alike domain is
 * rejected, never trusted.
 *
 * Safety bounds (Phase 9/18/21 of the master spec):
 *   - http(s) only, same-domain links, SSRF-validated via url-safety.ts
 *   - ≤ MAX_PAGES pages per company, ≤ 8s per request, response bytes capped
 *   - bounded candidate verification (≤ MAX_DISCOVERY_CANDIDATES homepage
 *     fetches per company), bounded search (≤ 2 queries, cached 7 days)
 *   - no recursion, no assets/images/videos/PDFs, no repeated URL fetches
 *   - all fetch concurrency is bounded by the caller (enrichment drain)
 */

import { load } from "cheerio";
import { getRedisClient } from "../redis";
import {
  canonicalNcrCity,
  extractPostalCode,
  hasIndianPostalCode,
  hostMatchesCompany,
  isStreetLevelAddress,
  significantCompanyTokens,
  stripPostalCode,
} from "./address";
import {
  isSafeSameSiteLink,
  resolvePageLink,
  rootDomainOf,
  sanitizeExternalUrl,
} from "./url-safety";
import type { DiscoveredOffice } from "./location-registry";

// ── Tuning ────────────────────────────────────────────────────────────────

export const MAX_PAGES_PER_COMPANY = 6;
const FETCH_TIMEOUT_MS = 8000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB cap
const MAX_PREFERRED_PAGES = 5;
/** Homepage fetches spent verifying discovery candidates (per company). */
const MAX_DISCOVERY_CANDIDATES = 5;
const MAX_SEARCH_QUERIES = 2;
const MAX_SEARCH_CANDIDATES = 3;

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 GoHyredStartupRadar/1.0";

// Official pages most likely to carry company offices — same-domain only.
const PREFERRED_PATHS = [
  "/contact",
  "/contact-us",
  "/locations",
  "/offices",
  "/our-locations",
  "/about",
  "/about-us",
  "/company",
  "/careers",
];

/**
 * Public platforms / job boards / aggregators that are NEVER company official
 * domains. Also excludes hosts that only make sense as fetch targets of the
 * job crawlers (appcast/vercel/ainterviews), where a slug would be internal.
 */
const PLATFORM_HOST_BLOCKLIST = new Set([
  "linkedin.com", "in.linkedin.com", "indeed.com", "in.indeed.com", "naukri.com",
  "glassdoor.com", "facebook.com", "instagram.com", "x.com", "twitter.com",
  "wikipedia.org", "youtube.com", "crunchbase.com", "zoominfo.com",
  "rocketreach.co", "reddit.com", "internshala.com", "wellfound.com",
  "cutshort.io", "ambitionbox.com", "builtin.com", "google.com",
  "apollographql.com", "apollo.io",
  // Job boards / aggregators / third-party directories
  "jooble.org", "jooble.com", "adzuna.in", "adzuna.com", "jobicy.com",
  "jobhai.com", "workatastartup.com", "instahyre.com", "foundit.in",
  "shine.com", "timesjobs.com", "monster.com", "monsterindia.com",
  "careerjet.com", "simplyhired.com", "ziprecruiter.com", "theladder.in",
  "appcast.io", "click.appcast.io", "vercel.app", "ainterviews.com",
  "carrierhubai.vercel.app", "indeed.in", "glassdoor.co.in", "linkedin.co.in",
  "kaggle.com", "turing.com", "hackerrank.com", "topcoder.com",
  // Short-link redirector (greenhouse) — no company slug in the path.
  "grnh.se",
]);

/**
 * ATS / hiring platforms. Their pages are NOT official company sites, but a
 * company slug embedded in the URL (host subdomain or first path segment) is
 * company-owned evidence usable to derive a candidate official domain.
 */
const ATS_HOST_PATTERN =
  /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|myworkdayjobs\.com|icims\.com|jobvite\.com|workable\.com|teamtailor\.com|recruitee\.com|bamboohr\.com|successfactors\.eu|ripplehire\.com|pageuppeople\.com|jazzhr\.com|breezy\.hr|pinpointhq\.com|oraclecloud\.com|zohorecruit\.in|zohorecruit\.com|phenompeople\.net|phenompeople\.com|grnh\.se)$/i;

function isBlockedPlatformHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  return [...PLATFORM_HOST_BLOCKLIST].some((b) => h === b || h.endsWith(`.${b}`));
}

function isAtsHost(host: string): boolean {
  return ATS_HOST_PATTERN.test(host.toLowerCase());
}

// ── Result types ──────────────────────────────────────────────────────────

export interface DiscoveryResult {
  /** Confirmed official website (scheme://host) or null. */
  website: string | null;
  offices: DiscoveredOffice[];
  pagesChecked: string[];
  errors: string[];
}

// ── Bounded fetch helper ──────────────────────────────────────────────────

async function fetchText(url: string): Promise<string | null> {
  const safe = await sanitizeExternalUrl(url);
  if (!safe) return null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const res = await fetch(safe, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
      redirect: "follow",
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok || !res.body) return null;
    const type = res.headers.get("content-type") || "";
    if (!/text\/html|application\/xhtml|application\/xml|application\/json|text\/plain/i.test(type)) {
      // PDFs/zip/images are never parsed.
      if (/pdf|zip|octet-stream|image\//i.test(type)) return null;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    const chunks: string[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return chunks.join("");
  } catch {
    return null; // timeout / DNS / connection errors are all non-fatal
  }
}

/** Tiny bounded-concurrency helper. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

// ── Company-name ↔ site evidence checks ───────────────────────────────────

/** Any significant company token appears in the text (used for titles). */
function textOverlapsCompany(text: string | null | undefined, companyName: string): boolean {
  const tokens = significantCompanyTokens(companyName);
  if (tokens.length === 0) return true; // no tokens → don't over-reject
  const t = (text || "").toLowerCase();
  return tokens.some((tok) => t.includes(tok));
}

/** Any significant company token appears in the host (used for direct/career hosts). */
export function hostOverlapsCompany(host: string, companyName: string): boolean {
  const tokens = significantCompanyTokens(companyName);
  if (tokens.length === 0) return false;
  const h = host.toLowerCase().replace(/^www\./, "");
  if (h === tokens.join("")) return true;
  return tokens.some((t) => h.includes(t));
}

function pageTitleSupportsCompany(title: string, companyName: string): boolean {
  return textOverlapsCompany(title, companyName);
}

function jsonLdNamePlausible(jsonName: string | null | undefined, companyName: string): boolean {
  if (!jsonName) return true; // absent name → don't over-reject
  return textOverlapsCompany(jsonName, companyName);
}

// ── JSON-LD parsing ───────────────────────────────────────────────────────

type Scalar = string | number | boolean | null;
type JsonNode = { [k: string]: JsonNode | Scalar | JsonNode[] | Scalar[] } | JsonNode[] | Scalar;

function asString(v: JsonNode | Scalar | undefined): string | null {
  if (typeof v === "string") return v.trim() || null;
  if (v && typeof v === "object" && !Array.isArray(v) && typeof (v as any).name === "string") {
    return (v as any).name.trim() || null;
  }
  return null;
}

function collectNodes(node: JsonNode, out: any[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, out);
    return;
  }
  if (node && typeof node === "object") {
    out.push(node);
    for (const k of Object.keys(node)) {
      const v = (node as any)[k];
      if (Array.isArray(v) || (v && typeof v === "object")) collectNodes(v, out);
    }
  }
}

const ORGANIZATION_TYPES = [
  "Organization", "Corporation", "LocalBusiness", "EducationalOrganization",
  "GovernmentOrganization", "NGO", "PerformingGroup", "SportsOrganization",
  "MedicalOrganization", "ProfessionalService", "Store", "Restaurant", "Hotel",
];

function typeMatches(node: any, types: string[]): boolean {
  const t = node?.["@type"];
  const list = Array.isArray(t) ? t : [t];
  return list.some((x: any) => typeof x === "string" && types.includes(x));
}

function parsePostalAddress(addr: any): DiscoveredOffice | null {
  if (!addr || typeof addr !== "object") return null;
  const country = asString(addr.addressCountry) || undefined;
  const streetAddress = asString(addr.streetAddress) || null;
  const address = asString(addr.addressLocality) || null;
  const city = address || asString(addr.addressLocality) || null;
  const region = asString(addr.addressRegion) || null;
  const postalCode = asString(addr.postalCode) || null;
  if (!streetAddress && !city && !region) return null;
  // Ignore web-addresses / PO boxes masquerading as PostalAddress.
  if (/^(http|www\.)/i.test(streetAddress || "")) return null;
  const out: DiscoveredOffice = {
    streetAddress: streetAddress || null,
    address: streetAddress ? address : null, // locality line only when street exists
    city,
    region,
    postalCode,
    country: country || "India",
    source: "WEBSITE_JSONLD",
  };
  return out;
}

function extractAddressesFromJsonLd(html: string, sourceUrl: string, companyName: string): DiscoveredOffice[] {
  const offices: DiscoveredOffice[] = [];
  const scripts = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  if (!scripts) return offices;

  for (const script of scripts) {
    const raw = script.replace(/<script[^>]*>|<\/script>/gi, "");
    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    const nodes: any[] = [];
    collectNodes(parsed, nodes);

    for (const node of nodes) {
      if (!typeMatches(node, ORGANIZATION_TYPES)) continue;
      if (!jsonLdNamePlausible(asString(node.name), companyName)) continue;
      if (!node.address && !node.location) continue;

      const addresses = Array.isArray(node.address) ? node.address : [node.address];
      for (const addr of addresses) {
        const office = parsePostalAddress(addr);
        if (office) offices.push({ ...office, sourceUrl });
      }
      // location: { "@type": "Place", address: {...} }
      const locs = Array.isArray(node.location) ? node.location : [node.location];
      for (const loc of locs) {
        if (loc && typeof loc === "object" && loc.address) {
          const office = parsePostalAddress(loc.address);
          if (office) offices.push({ ...office, sourceUrl });
        }
      }
    }
  }
  return offices;
}

// ── Conservative HTML extraction ──────────────────────────────────────────

/** Free-text heuristic: does this string look like a usable Indian address? */
function looksLikeUsableAddress(text: string): boolean {
  if (text.length < 15 || text.length > 600) return false;
  const hasPin = hasIndianPostalCode(text);
  const streetLevel = isStreetLevelAddress(text);
  const mentionsIndia = /\bindia\b/i.test(text);
  if (hasPin && streetLevel) return true;
  if (streetLevel && mentionsIndia) return true;
  if (hasPin && mentionsIndia) return true;
  return false;
}

function textToOffice(text: string, sourceUrl: string): DiscoveredOffice | null {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!looksLikeUsableAddress(cleaned)) return null;
  const postalCode = extractPostalCode(cleaned);
  const withoutPin = stripPostalCode(cleaned).replace(/\s*,\s*,/g, ",").trim();
  const city = canonicalNcrCity(withoutPin);
  const mentionsIndia = /,?\s*india$/i.test(withoutPin) || /\bindia\b/i.test(withoutPin);

  if (city) {
    // Split street portion off the NCR city token.
    const idx = withoutPin.toLowerCase().indexOf(city.toLowerCase());
    const street = idx > 0 ? withoutPin.slice(0, idx) : withoutPin;
    return {
      streetAddress: street.replace(/[,;\s]+$/g, "").trim() || withoutPin,
      city,
      postalCode: postalCode || null,
      country: "India",
      source: "WEBSITE_HTML",
      sourceUrl,
    };
  }
  // Non-NCR (e.g. Bengaluru HQ) — keep whatever Indian city text we can.
  const lastPart = withoutPin.replace(/,?\s*india$/i, "").split(",").pop()?.trim() || null;
  return {
    address: withoutPin,
    city: lastPart || null,
    postalCode: postalCode || null,
    country: "India",
    source: "WEBSITE_HTML",
    sourceUrl,
  };
}

function extractAddressesFromHtml(html: string, sourceUrl: string): DiscoveredOffice[] {
  const offices: DiscoveredOffice[] = [];
  const $ = load(html);

  $("address").each((_, el) => {
    const text = $(el).text();
    const office = textToOffice(text, sourceUrl);
    if (office) offices.push(office);
  });

  // Microdata / schema.org via plain attributes (no JSON-LD on page).
  $("[itemprop='streetAddress'], [itemprop='addressLocality'], [itemprop='postalCode']").each((_, el) => {
    const item = $(el).closest("[itemtype]").first();
    const container = item.length > 0 ? item : $(el).parent();
    const text = container.text();
    const office = textToOffice(text, sourceUrl);
    if (office) offices.push(office);
  });

  return offices;
}

// ── Candidate generation: career URLs ─────────────────────────────────────

function firstPathSegment(path: string): string | null {
  const seg = (path.split("?")[0] || "").split("/").filter(Boolean)[0];
  return seg || null;
}

function atsSlug(host: string, path: string): string | null {
  const h = host.toLowerCase().replace(/^www\./, "");
  const pathSeg = firstPathSegment(path);
  if (/(^|\.)greenhouse\.io$/.test(h)) return pathSeg;
  if (/(^|\.)lever\.co$/.test(h)) {
    const sub = h.match(/^([^.]+)\.jobs\.lever\.co$/);
    if (sub) return sub[1];
    return pathSeg;
  }
  if (/(^|\.)ashbyhq\.com$/.test(h)) return pathSeg;
  if (/(^|\.)smartrecruiters\.com$/.test(h)) return pathSeg;
  if (/myworkdayjobs\.com$/.test(h)) return h.split(".")[0];
  if (/(^|\.)icims\.com$/.test(h)) {
    const sub = h.match(/^([^.]+)\.jobs\.icims\.com$/) || h.match(/^careers\.([^.]+)\.icims\.com$/);
    if (sub) return sub[1];
    return pathSeg;
  }
  if (/(^|\.)jobvite\.com$/.test(h)) return pathSeg;
  if (/(^|\.)phenompeople\.(net|com)$/.test(h)) return h.split(".")[0];
  if (/(^|\.)zohorecruit\.(in|com)$/.test(h)) return h.split(".")[0];
  if (/(^|\.)pageuppeople\.com$/.test(h)) return h.split(".")[0];
  return null;
}

export interface CareerCandidate {
  url: string;
  tier: "direct" | "ats";
}

/**
 * Derive candidate official domains from a company's OWN job posting URLs
 * (applyUrl/sourceUrl). Pure + deterministic:
 *   - direct company hosts (careers.roblox.com, www.mongodb.com, mottmac.com)
 *     → root domain
 *   - ATS platforms with a company slug (job-boards.greenhouse.io/<slug>,
 *     <slug>.wd5.myworkdayjobs.com, <slug>.zohorecruit.in) → https://<slug>.com
 * Platform/aggregator hosts are skipped entirely. All candidates are still
 * VERIFIED before use (tier "direct" → host overlap + title; "ats" → strict
 * host-token match + title).
 */
export function careerCandidateDomains(careerSiteUrls: string[] | null | undefined): CareerCandidate[] {
  const out: CareerCandidate[] = [];
  const seen = new Set<string>();
  const add = (url: string, tier: "direct" | "ats") => {
    if (url && !seen.has(url)) {
      seen.add(url);
      out.push({ url, tier });
    }
  };

  for (const raw of careerSiteUrls || []) {
    if (!raw) continue;
    let u: URL;
    try {
      u = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
    } catch {
      continue;
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (!host || isBlockedPlatformHost(host)) continue;

    if (isAtsHost(host)) {
      const slug = atsSlug(host, u.pathname);
      if (slug && /^[a-z0-9][a-z0-9-]{1,40}$/i.test(slug)) {
        const clean = slug.toLowerCase().replace(/[^a-z0-9]+/g, "");
        if (clean.length >= 3) add(`https://${clean}.com`, "ats");
      }
      continue;
    }
    const root = rootDomainOf(host);
    if (root && !isBlockedPlatformHost(root)) add(`https://${root}`, "direct");
  }
  return out;
}

// ── Candidate generation: curated well-known domains ──────────────────────

/**
 * Hand-verified official domains for well-known companies (fallback when no
 * career-URL evidence exists and search is unavailable). Lookup is exact on
 * the lowercased company name (aliases included). Each entry still passes the
 * title check at verification time.
 */
const CURATED_DOMAINS: Record<string, string> = {
  "amazon": "amazon.com",
  "accenture": "accenture.com",
  "accenture in india": "accenture.com",
  "mckinsey & company": "mckinsey.com",
  "deloitte": "deloitte.com",
  "mastercard": "mastercard.com",
  "mongodb": "mongodb.com",
  "openai": "openai.com",
  "canva": "canva.com",
  "roblox": "roblox.com",
  "airbnb": "airbnb.com",
  "adobe": "adobe.com",
  "servicenow": "servicenow.com",
  "zscaler": "zscaler.com",
  "snowflake": "snowflake.com",
  "phonepe": "phonepe.com",
  "swiggy": "swiggy.com",
  "lenskart": "lenskart.com",
  "lenskart.com": "lenskart.com",
  "optum india": "optum.com",
  "cbre": "cbre.com",
  "bupa": "bupa.com",
  "elsevier": "elsevier.com",
  "milliman": "milliman.com",
  "healthkart": "healthkart.com",
  "times internet": "timesinternet.in",
  "wwf-india": "wwfindia.org",
  "ets": "ets.org",
  "barclays": "barclays.com",
  "natwest group": "natwestgroup.com",
  "american express": "americanexpress.com",
  "bain & company": "bain.com",
  "hcltech": "hcltech.com",
  "gartner": "gartner.com",
  "sumo logic": "sumologic.com",
  "simcorp": "simcorp.com",
  "ust": "ust.com",
  "exl": "exlservice.com",
  "bold": "bold.com",
  "easemytrip": "easemytrip.com",
  "easemytrip.com": "easemytrip.com",
  "policybazaar": "policybazaar.com",
  "policybazaar.com": "policybazaar.com",
  "synchrony": "synchrony.com",
  "thales": "thalesgroup.com",
  "luxoft": "luxoft.com",
  "teamviewer": "teamviewer.com",
  "s&p global": "spglobal.com",
  "sp global": "spglobal.com",
  "macquarie group": "macquarie.com",
  "siemens energy": "siemens-energy.com",
  "air liquide": "airliquide.com",
  "expedia group": "expediagroup.com",
  "kyndryl": "kyndryl.com",
  "jabil": "jabil.com",
  "dunnhumby": "dunnhumby.com",
  "wood mackenzie": "woodmac.com",
  "payoneer": "payoneer.com",
  "onespan": "onespan.com",
  "anaplan": "anaplan.com",
  "bitwarden": "bitwarden.com",
  "speechify": "speechify.com",
  "assystem": "assystem.com",
  "l.e.k. consulting": "lek.com",
  "sonata software": "sonata-software.com",
  "insurity": "insurity.com",
  "framework ventures": "framework.ventures",
  "cvent": "cvent.com",
  "alight solutions": "alight.com",
  "spark eighteen": "sparkeighteen.com",
  "inizio evoke": "inizioevoke.com",
  "mott macdonald": "mottmac.com",
};

export function curatedCandidateDomains(companyName: string): string[] {
  const key = (companyName || "").toLowerCase().trim();
  if (!key) return [];
  const domain = CURATED_DOMAINS[key];
  if (!domain) return [];
  // Fuzzy alias: "Lenskart.com" vs "Lenskart" vs "Lenskart Pvt Ltd" — match by
  // significant token prefix when the exact key missed.
  const tokens = significantCompanyTokens(companyName);
  if (tokens.length > 0) {
    for (const [k, d] of Object.entries(CURATED_DOMAINS)) {
      if (key === k) continue;
      const kTokens = significantCompanyTokens(k);
      if (kTokens.length > 0 && kTokens.every((t) => tokens.includes(t))) return [d];
    }
  }
  return domain ? [domain] : [];
}

// ── Search legs ───────────────────────────────────────────────────────────

const SEARCH_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
/** Empty results are cached briefly so an exhausted/broken search provider is
 *  NOT re-hit on every company of every run (a quota-0 SerpAPI account would
 *  otherwise absorb 2 pointless 429s per company per run). */
const SEARCH_NEGATIVE_TTL_SECONDS = 6 * 60 * 60; // 6 hours
function searchCacheKey(query: string): string {
  return `startup_radar:domain_search:v1:${query.replace(/[^a-z0-9]+/gi, "_").toLowerCase().slice(0, 80)}`;
}

/** SerpAPI keys — same rotation pattern the job crawlers already use. */
function getSerpApiKeys(): string[] {
  const csv = process.env.SERPAPI_KEYS || "";
  if (csv) {
    return csv.split(",")
      .map((k) => k.trim().replace(/^["']|["']$/g, "").replace(/[\r\n]/g, ""))
      .filter(Boolean);
  }
  const k1 = process.env.SERPAPI_KEY || process.env.SERPAPI_API_KEY || "";
  const k2 = process.env.SERPAPI_KEY_TWO || process.env.SERP_API_KEY_TWO || "";
  const k3 = process.env.SERPAPI_KEY_THREE || process.env.SERP_API_KEY_THREE || "";
  return [k1, k2, k3]
    .map((k) => k.trim().replace(/^["']|["']$/g, "").replace(/[\r\n]/g, ""))
    .filter(Boolean);
}

/**
 * Google web search via SerpAPI (already an integrated provider). Returns
 * candidate hostnames only — never trusted directly, always verified later.
 * Rotates keys on quota/rate-limit errors. Bounded: one request per key max.
 */
async function serpapiDomains(query: string): Promise<string[]> {
  const keys = getSerpApiKeys();
  if (keys.length === 0) return [];
  for (const apiKey of keys) {
    try {
      const url = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(query)}&num=5&api_key=${apiKey}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (res.status === 429 || res.status === 402) continue; // rotate
      if (!res.ok) return [];
      const data = await res.json();
      if (data.error) {
        if (/quota|out of searches|rate limit/i.test(data.error)) continue; // rotate
        return [];
      }
      const domains: string[] = [];
      for (const result of data.organic_results || []) {
        if (!result?.link) continue;
        try {
          const u = new URL(result.link);
          const host = u.hostname.toLowerCase().replace(/^www\./, "");
          if (host && !isBlockedPlatformHost(host) && !isAtsHost(host)) domains.push(host);
        } catch {
          /* ignore malformed result */
        }
      }
      return domains;
    } catch {
      return []; // network failure — non-fatal
    }
  }
  return [];
}

/** DuckDuckGo HTML fallback (kept — works in some environments). */
async function duckduckgoDomains(query: string): Promise<string[]> {
  try {
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const $ = load(html);
    const domains: string[] = [];
    $("a.result__a").each((_, el) => {
      const href = $(el).attr("href") || "";
      const m = href.match(/uddg=([^&]+)/);
      const target = m ? decodeURIComponent(m[1]) : href;
      try {
        const u = new URL(target);
        if (!isBlockedPlatformHost(u.hostname) && !isAtsHost(u.hostname)) {
          domains.push(u.hostname.toLowerCase().replace(/^www\./, ""));
        }
      } catch {
        /* ignore malformed result */
      }
    });
    return domains;
  } catch {
    return [];
  }
}

/** Search-candidate hosts, cached 7 days in Redis. */
export async function searchCandidateHosts(query: string): Promise<string[]> {
  try {
    const redis = getRedisClient();
    if (redis) {
      const cached = await redis.get(searchCacheKey(query));
      if (cached) {
        try {
          return JSON.parse(cached);
        } catch {
          /* corrupted cache → refetch */
        }
      }
    }
    const hosts = await serpapiDomains(query);
    const fallback = hosts.length === 0 ? await duckduckgoDomains(query) : [];
    const merged = Array.from(new Set([...hosts, ...fallback]));
    if (redis) {
      // Cache hits for 7 days AND misses for 6 hours: a miss must also be
      // remembered, otherwise a quota-0/broken provider is re-queried for
      // every company in every run (bounded load, per spec §21).
      const ttl = merged.length > 0 ? SEARCH_CACHE_TTL_SECONDS : SEARCH_NEGATIVE_TTL_SECONDS;
      await redis.set(searchCacheKey(query), JSON.stringify(merged), "EX", ttl).catch(() => {});
    }
    return merged;
  } catch {
    return [];
  }
}

// ── Official-domain discovery ─────────────────────────────────────────────

interface DomainCandidate {
  url: string;
  tier: "known" | "curated" | "direct" | "ats" | "search";
}

/**
 * Deterministic verification of a non-trusted candidate. Returns true only
 * when the candidate homepage carries the company's own signals:
 *   - curated:  homepage <title> overlaps company tokens (hand-picked map is
 *               the trust source; the fetch guards against dead/renamed sites)
 *   - direct:   host overlaps a company token AND (title OR JSON-LD name)
 *   - ats:      STRICT host match (slug-derived, weakest evidence) AND (title
 *               OR JSON-LD name)
 *   - search:   STRICT host match AND (title OR JSON-LD name)
 */
async function verifyCandidate(
  url: string,
  tier: Exclude<DomainCandidate["tier"], "known">,
  companyName: string
): Promise<boolean> {
  const home = await fetchText(url);
  if (!home) return false;
  const title = load(home)("title").first().text();
  // Org name signal: parse JSON-LD for the Organization name only.
  let orgName: string | null = null;
  const scripts = home.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const script of scripts) {
    try {
      const parsed = JSON.parse(script.replace(/<script[^>]*>|<\/script>/gi, ""));
      const nodes: any[] = [];
      collectNodes(parsed, nodes);
      const org = nodes.find((n) => typeMatches(n, ORGANIZATION_TYPES));
      if (org && asString(org.name)) {
        orgName = asString(org.name);
        break;
      }
    } catch {
      /* ignore malformed JSON-LD */
    }
  }
  const textOk = pageTitleSupportsCompany(title, companyName) || jsonLdNamePlausible(orgName, companyName);

  if (tier === "curated") return textOk;

  const u = new URL(url);
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (tier === "direct") {
    return hostOverlapsCompany(host, companyName) && textOk;
  }
  // ats / search — strict host-token match.
  return hostMatchesCompany(host, companyName) && textOk;
}

/**
 * Find the company's official domain.
 *
 * Priority: known website → curated map → career-derived candidates → search.
 * Every non-known candidate is fetched once and verified; the first verified
 * candidate wins. Returns the verified scheme://host (null when nothing
 * verifies).
 */
async function discoverOfficialDomain(
  companyName: string,
  knownWebsite: string | null,
  careerSiteUrls: string[] | null
): Promise<{ website: string | null; domain: string | null; errors: string[] }> {
  const errors: string[] = [];

  // 1) Trusted website already stored in the DB.
  if (knownWebsite) {
    const safe = await sanitizeExternalUrl(knownWebsite);
    if (safe) {
      const u = new URL(safe);
      return { website: safe, domain: rootDomainOf(u.hostname), errors };
    }
    errors.push(`Known website rejected by SSRF guard: ${knownWebsite}`);
    return { website: null, domain: null, errors };
  }

  const tokens = significantCompanyTokens(companyName);

  // 2) Non-search candidates: curated + career-derived (bounded, verified).
  const candidates: DomainCandidate[] = [];
  for (const d of curatedCandidateDomains(companyName)) {
    candidates.push({ url: `https://${d}`, tier: "curated" });
  }
  for (const c of careerCandidateDomains(careerSiteUrls)) {
    candidates.push({ url: c.url, tier: c.tier });
  }
  const seen = new Set<string>();
  let verifiedCount = 0;
  for (const cand of candidates.slice(0, MAX_DISCOVERY_CANDIDATES)) {
    if (seen.has(cand.url)) continue;
    seen.add(cand.url);
    verifiedCount++;
    if (cand.tier !== "known" && (await verifyCandidate(cand.url, cand.tier, companyName))) {
      const u = new URL(cand.url);
      return { website: cand.url, domain: rootDomainOf(u.hostname), errors };
    }
    errors.push(`Candidate rejected for "${companyName}": ${cand.url}`);
    if (verifiedCount >= MAX_DISCOVERY_CANDIDATES) break;
  }

  // 3) Search leg — only for names with significant tokens, and never when a
  // curated candidate exists. A curated entry is a hand-verified mapping: if
  // its homepage could not be fetched (bot-blocked, redirect loop, …) the
  // right outcome is "not found", NOT a search look-alike (mckinsey.com →
  // mckinsey.org is the failure mode this rule prevents).
  const hasCurated = curatedCandidateDomains(companyName).length > 0;
  if (tokens.length === 0 || hasCurated) {
    if (tokens.length === 0) {
      errors.push(`No official domain found for "${companyName}" (no searchable name tokens).`);
    } else {
      errors.push(`Curated domain unreachable/unsupported for "${companyName}" — not falling back to a different site.`);
    }
    return { website: null, domain: null, errors };
  }

  const queries = [
    `"${companyName.slice(0, 60)}" official website`,
    `"${companyName.slice(0, 60)}" careers`,
  ].slice(0, MAX_SEARCH_QUERIES);

  const searchCandidates: string[] = [];
  for (const query of queries) {
    if (searchCandidates.length >= MAX_SEARCH_CANDIDATES) break;
    const hosts = await searchCandidateHosts(query);
    for (const host of hosts) {
      if (searchCandidates.length >= MAX_SEARCH_CANDIDATES) break;
      if (isBlockedPlatformHost(host) || isAtsHost(host)) continue;
      if (!hostMatchesCompany(host, companyName)) continue; // strict for search
      if (!seen.has(`https://${host}`)) {
        seen.add(`https://${host}`);
        searchCandidates.push(`https://${host}`);
      }
    }
    await new Promise((r) => setTimeout(r, 1500)); // be polite between queries
  }

  for (const url of searchCandidates) {
    if (await verifyCandidate(url, "search", companyName)) {
      const u = new URL(url);
      return { website: url, domain: rootDomainOf(u.hostname), errors };
    }
    errors.push(`Search candidate rejected for "${companyName}": ${url}`);
  }

  errors.push(`No official domain found for "${companyName}".`);
  return { website: null, domain: null, errors };
}

// ── Main discovery entry ──────────────────────────────────────────────────

/**
 * Discover verified office evidence for one company from its official site.
 *
 * @param companyName    - display name (e.g. "Acme Technologies Pvt Ltd")
 * @param knownWebsite   - optional already-known official URL (DB-trusted)
 * @param careerSiteUrls - the company's own job posting URLs (applyUrl /
 *                         sourceUrl) — used to derive the official domain and,
 *                         when same-site, added to the bounded page set
 * @returns offices with source/sourceUrl + the confirmed website.
 */
export async function discoverCompanyOffices(
  companyName: string,
  knownWebsite: string | null = null,
  careerSiteUrls: string[] | null = null
): Promise<DiscoveryResult> {
  const errors: string[] = [];
  const pagesChecked: string[] = [];
  const offices: DiscoveredOffice[] = [];
  const seenAddresses = new Set<string>();

  const addOffices = (found: DiscoveredOffice[]) => {
    for (const o of found) {
      const key = `${o.streetAddress || ""}|${o.address || ""}|${o.city || ""}`.toLowerCase();
      if (seenAddresses.has(key)) continue;
      seenAddresses.add(key);
      offices.push(o);
    }
  };

  // 1) Resolve the official domain.
  const site = await discoverOfficialDomain(companyName, knownWebsite, careerSiteUrls);
  errors.push(...site.errors);

  if (site.website && site.domain) {
    const rootUrl = site.website;

    // 2) Build the bounded page set: root + preferred paths (same-site) +
    //    same-site career URLs from the company's own job postings.
    const root = new URL(rootUrl);
    const pageUrls = new Set<string>([root.origin + "/"]);
    for (const p of PREFERRED_PATHS.slice(0, MAX_PREFERRED_PAGES)) {
      const candidate = resolvePageLink(p, root.origin, site.domain);
      if (candidate) pageUrls.add(candidate);
    }
    for (const careerUrl of careerSiteUrls || []) {
      if (pageUrls.size >= MAX_PAGES_PER_COMPANY) break;
      const safe = await sanitizeExternalUrl(careerUrl);
      if (safe && isSafeSameSiteLink(safe, site.domain)) pageUrls.add(safe);
    }

    const urls = Array.from(pageUrls).slice(0, MAX_PAGES_PER_COMPANY);

    // 3) Fetch pages (bounded concurrency within the company too).
    const pages = await mapLimit(urls, 3, async (url) => ({ url, html: await fetchText(url) }));

    for (const { url, html } of pages) {
      if (!html) continue;
      pagesChecked.push(url);

      const fromJsonLd = extractAddressesFromJsonLd(html, url, companyName);
      addOffices(fromJsonLd);

      // HTML fallback only when JSON-LD gave nothing for this page.
      if (fromJsonLd.length === 0) {
        addOffices(extractAddressesFromHtml(html, url));
      }

      // A page proving an NCR street-level office is enough — stop the page
      // budget early. Non-NCR HQ-only evidence (e.g. Bengaluru) keeps looking
      // so the corresponding NCR office page still gets a chance.
      const hasNcrOffice = offices.some((o) => canonicalNcrCity(o.city));
      if (hasNcrOffice) break;
    }
  }

  if (offices.length === 0) {
    errors.push(`No verified office address found for "${companyName}".`);
  }

  return { website: site.website, offices, pagesChecked, errors };
}