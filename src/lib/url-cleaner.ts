/**
 * URL Canonicalization Helper
 *
 * Produces a DETERMINISTIC canonical form of a job URL so that the same posting
 * fetched with different tracking parameters resolves to the SAME key:
 *
 *   https://in.linkedin.com/jobs/view/foo-123?position=10&pageNum=0&refId=abc
 *   https://in.linkedin.com/jobs/view/foo-123?position=9&refId=xyz&trackingId=q
 *
 * both become  https://in.linkedin.com/jobs/view/foo-123
 *
 * Rules:
 *   - Strips known non-identity tracking parameters (utm_*, ref, refId,
 *     trackingId, position, pageNum, fbclid, gclid, msclkid, ...).
 *   - Preserves identity-bearing ATS parameters (gh_jid, jobId, id, reqId,
 *     jid, rlkey, tk, ...) — a different value there means a different job.
 *   - Lowercases the hostname, strips default ports, removes fragments,
 *     collapses trailing slashes, and sorts remaining query params so
 *     identical URLs in different param orders compare equal.
 */

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "ref",
  "refid",
  "ref_id",
  "source",
  "src",
  "trackingid",
  "tracking_id",
  "position",
  "pagenum",
  "page_num",
  "offset",
  "index",
  "trk",
  "trkInfo",
  "trk_info",
  "lipi",
  "originalSubdomain",
  "subdomain",
  "fbclid",
  "gclid",
  "gclsrc",
  "msclkid",
  "dclid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "si",
  "feature",
  "utm",
  "_ga",
  "_gl",
  "ncid",
  "sc_cid",
  "campaign",
  "campaign_id",
  "wv",
  "al_applink_data",
]);

/**
 * Canonicalize a job URL. Returns null for empty/invalid input, otherwise a
 * stable canonical string (never null). Falls back to the trimmed input when
 * URL parsing fails so no identity information is lost.
 */
export function canonicalizeUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Fast-path: relative URLs (e.g. "/job/123" hrefs) — normalize without host
  try {
    const parsed = new URL(trimmed);

    // Normalize hostname to lowercase
    parsed.hostname = parsed.hostname.toLowerCase();

    // Drop default ports
    if (
      (parsed.protocol === "http:" && parsed.port === "80") ||
      (parsed.protocol === "https:" && parsed.port === "443")
    ) {
      parsed.port = "";
    }

    // Remove fragments (never identity-bearing for job URLs)
    parsed.hash = "";

    // Filter tracking params; keep identity-bearing ones, sorted for determinism
    const keep: Array<[string, string]> = [];
    parsed.searchParams.forEach((val, key) => {
      const lowerKey = key.toLowerCase();
      if (!TRACKING_PARAMS.has(lowerKey)) {
        keep.push([key, val]);
      }
    });
    keep.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

    parsed.search = keep.length > 0 ? `?${new URLSearchParams(keep).toString()}` : "";

    // Collapse trailing slash (but keep root "/")
    let clean = parsed.toString();
    if (clean.endsWith("/") && parsed.pathname !== "/") {
      clean = clean.slice(0, -1);
    }

    return clean;
  } catch {
    // Not an absolute URL: normalize what we can without losing identity
    const lowerHost = trimmed.replace(/^([A-Za-z][A-Za-z0-9+.-]*:\/\/)?([^/?#]+)/, (_m, proto, host) => {
      return `${proto || ""}${host.toLowerCase()}`;
    });
    return lowerHost.replace(/#.*$/, "").replace(/\/+$/, "");
  }
}
