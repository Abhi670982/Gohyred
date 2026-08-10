/**
 * Centralized Job Source & URL Integrity Module for GoHyred
 * Handles strict URL canonicalization, validation, source detection, and source-integrity checks.
 */

export const PORTAL_CANONICAL_DOMAINS: Record<string, string[]> = {
  linkedin: ["linkedin.com", "lnkd.in"],
  wellfound: ["wellfound.com", "angel.co"],
  indeed: ["indeed.com", "indeed.co.in"],
  internshala: ["internshala.com"],
  naukri: ["naukri.com"],
  foundit: ["foundit.in", "foundit.com", "monsterindia.com"],
};

export const COMPANY_CAREER_DOMAINS = [
  "greenhouse.io",
  "lever.co",
  "workday.com",
  "myworkdayjobs.com",
  "smartrecruiters.com",
  "bamboohr.com",
  "ashbyhq.com",
  "recruitee.com",
  "phenom.com",
  "icims.com",
  "taleo.net",
];

const KNOWN_HOMEPAGES = new Set([
  "https://linkedin.com",
  "https://www.linkedin.com",
  "https://www.linkedin.com/jobs",
  "https://www.linkedin.com/jobs/",
  "https://wellfound.com",
  "https://www.wellfound.com",
  "https://wellfound.com/jobs",
  "https://wellfound.com/jobs/",
  "https://indeed.com",
  "https://www.indeed.com",
  "https://in.indeed.com",
  "https://www.indeed.com/jobs",
  "https://internshala.com",
  "https://www.internshala.com",
  "https://internshala.com/jobs",
  "https://internshala.com/internships",
  "https://naukri.com",
  "https://www.naukri.com",
  "https://foundit.in",
  "https://www.foundit.in",
]);

// Non-identity tracking query parameters to strip
const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "ref",
  "refid",
  "source",
  "trackingid",
  "fbclid",
  "gclid",
  "msclkid",
  "_ga",
  "_gl",
  "ncid",
  "originalsubdomain",
  "trk",
  "tracking",
]);

/**
 * Extracts normalized domain name from URL.
 */
export function getDomainFromUrl(urlStr?: string | null): string | null {
  if (!urlStr || typeof urlStr !== "string") return null;
  const trimmed = urlStr.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed.startsWith("http://") || trimmed.startsWith("https://") ? trimmed : `https://${trimmed}`);
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * Centralized URL Normalizer:
 * Trims whitespace, forces HTTPS when safe, strips non-identity tracking params,
 * preserves job IDs and required query params (e.g. `jk=` for Indeed, `id=`, `jobId=`).
 */
export function normalizeJobUrl(source: string | null | undefined, rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  let trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Add https protocol if missing
  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
    trimmed = `https://${trimmed}`;
  }

  // Convert http to https
  if (trimmed.startsWith("http://")) {
    trimmed = trimmed.replace(/^http:\/\//i, "https://");
  }

  try {
    const parsed = new URL(trimmed);

    // Strip fragment (#...)
    parsed.hash = "";

    // Clean query parameters
    const cleanedParams = new URLSearchParams();
    parsed.searchParams.forEach((val, key) => {
      const lowerKey = key.toLowerCase();
      if (!TRACKING_PARAMS.has(lowerKey)) {
        cleanedParams.append(key, val);
      }
    });

    parsed.search = cleanedParams.toString();

    let clean = parsed.toString();
    // Strip trailing slash if pathname is not just "/"
    if (clean.endsWith("/") && parsed.pathname !== "/") {
      clean = clean.slice(0, -1);
    }

    return clean;
  } catch {
    return null;
  }
}

/**
 * Checks if a URL represents a portal homepage, landing page, search page, or generic category page.
 */
export function isHomepageOrGenericUrl(urlStr?: string | null): boolean {
  if (!urlStr || typeof urlStr !== "string") return true;
  const normalized = normalizeJobUrl("unknown", urlStr);
  if (!normalized) return true;

  const lower = normalized.toLowerCase().replace(/\/+$/, "");

  if (KNOWN_HOMEPAGES.has(lower)) {
    return true;
  }

  try {
    const parsed = new URL(normalized);
    const path = parsed.pathname.toLowerCase().replace(/\/+$/, "");
    const domain = parsed.hostname.toLowerCase().replace(/^www\./, "");

    // Pure domain homepage (e.g. https://www.linkedin.com or https://wellfound.com)
    if (path === "" || path === "/") {
      return true;
    }

    // Generic root portal landing paths
    const genericPaths = new Set([
      "/jobs",
      "/job",
      "/careers",
      "/internships",
      "/jobs-guest",
      "/seeker/job-search",
    ]);

    if (genericPaths.has(path) && !parsed.search) {
      return true;
    }

    // LinkedIn generic search page without specific job ID
    if (domain.includes("linkedin.com")) {
      if (path.includes("/jobs/search") && !parsed.searchParams.get("currentJobId")) {
        return true;
      }
      if (path === "/jobs" || path === "/jobs/") {
        return true;
      }
    }

    // Indeed generic landing without jk query param
    if (domain.includes("indeed.com")) {
      if (path === "/viewjob" && !parsed.searchParams.get("jk")) {
        return true;
      }
      if (path === "/" || path === "/jobs") {
        return true;
      }
    }

    // Wellfound generic landing
    if (domain.includes("wellfound.com") || domain.includes("angel.co")) {
      if (path === "/jobs" || path === "/role" || path === "/location") {
        return true;
      }
    }

    // Internshala generic landing
    if (domain.includes("internshala.com")) {
      if (path === "/jobs" || path === "/internships" || path.startsWith("/jobs/keyword-")) {
        // Keyword listing page is search results, not specific job
        return true;
      }
    }

    // Naukri generic landing
    if (domain.includes("naukri.com")) {
      if (path === "/" || path.endsWith("-jobs-in-india")) {
        return true;
      }
    }

    // Foundit generic landing
    if (domain.includes("foundit.in") || domain.includes("foundit.com")) {
      if (path === "/seeker/job-search" || path === "/") {
        return true;
      }
    }

    return false;
  } catch {
    return true;
  }
}

/**
 * Validates that a URL is an absolute HTTPS job-specific posting URL.
 */
export function isValidJobUrl(urlStr?: string | null): boolean {
  if (!urlStr || typeof urlStr !== "string") return false;
  const rawTrimmed = urlStr.trim();
  if (!rawTrimmed.startsWith("http://") && !rawTrimmed.startsWith("https://")) return false;

  const normalized = normalizeJobUrl("unknown", rawTrimmed);
  if (!normalized) return false;

  if (isHomepageOrGenericUrl(normalized)) return false;

  return true;
}

/**
 * Detects the true source origin from canonical URL domain.
 */
export function detectJobSource(urlStr?: string | null): string {
  if (!urlStr || typeof urlStr !== "string") return "unknown";
  const domain = getDomainFromUrl(urlStr);
  if (!domain) return "unknown";

  for (const [sourceKey, domains] of Object.entries(PORTAL_CANONICAL_DOMAINS)) {
    if (domains.some((d) => domain === d || domain.endsWith(`.${d}`))) {
      return sourceKey;
    }
  }

  // Check known ATS company career domains
  if (COMPANY_CAREER_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) {
    return "careers";
  }

  // Any non-portal URL pointing to an individual company site (e.g. company.com/careers/...)
  return "careers";
}

export interface SourceIntegrityResult {
  isValid: boolean;
  correctedSource: string;
  isHomepage: boolean;
  isInvalidUrl: boolean;
}

/**
 * Validates source/URL integrity and detects misclassifications or homepage URLs.
 */
export function validateJobSourceIntegrity(
  providedSource: string | null | undefined,
  urlStr: string | null | undefined
): SourceIntegrityResult {
  const normalizedSource = (providedSource || "unknown").toLowerCase().trim();
  const normalizedUrl = normalizeJobUrl(normalizedSource, urlStr);

  if (!normalizedUrl || !isValidJobUrl(normalizedUrl)) {
    return {
      isValid: false,
      correctedSource: normalizedSource,
      isHomepage: isHomepageOrGenericUrl(urlStr),
      isInvalidUrl: true,
    };
  }

  const detected = detectJobSource(normalizedUrl);

  // RULE 1: If source = "careers", URL CANNOT belong to a known portal (LinkedIn, Wellfound, Indeed, Internshala, Naukri, Foundit)
  if (normalizedSource === "careers") {
    if (detected !== "careers" && detected !== "unknown") {
      return {
        isValid: false,
        correctedSource: detected, // Misclassified portal job in careers
        isHomepage: false,
        isInvalidUrl: false,
      };
    }
    return {
      isValid: true,
      correctedSource: "careers",
      isHomepage: false,
      isInvalidUrl: false,
    };
  }

  // RULE 2: If provided source is a known portal, verify domain matches or correct to detected portal
  if (PORTAL_CANONICAL_DOMAINS[normalizedSource]) {
    const allowedDomains = PORTAL_CANONICAL_DOMAINS[normalizedSource];
    const domain = getDomainFromUrl(normalizedUrl);
    if (domain && allowedDomains.some((d) => domain === d || domain.endsWith(`.${d}`))) {
      return {
        isValid: true,
        correctedSource: normalizedSource,
        isHomepage: false,
        isInvalidUrl: false,
      };
    }

    // Mismatch: Provided source is "linkedin", but URL domain is "indeed.com"
    return {
      isValid: false,
      correctedSource: detected !== "unknown" ? detected : normalizedSource,
      isHomepage: false,
      isInvalidUrl: false,
    };
  }

  return {
    isValid: true,
    correctedSource: detected !== "unknown" ? detected : normalizedSource,
    isHomepage: false,
    isInvalidUrl: false,
  };
}
