/**
 * Safe utility for opening job application URLs in a new tab.
 * - Validates URL uses only http: or https: protocols (rejects javascript:, data:, etc.)
 * - Always passes noopener,noreferrer to prevent tab-napping attacks
 * - Detects Google search/share links and redirects to the actual portal job page
 */
export function openJob(url: string | null | undefined, source?: string): void {
  if (!url || typeof url !== "string") return;

  const resolved = resolvePortalUrl(url.trim(), source);
  try {
    const parsed = new URL(resolved);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return;
    }
    window.open(parsed.href, "_blank", "noopener,noreferrer");
  } catch {
    // Malformed or invalid URL — do not attempt to open
    return;
  }
}

/**
 * Detects Google search/share links and redirects to the actual portal job page.
 * Handles: google.com/search, google.com/url, serpapi share_link, etc.
 */
export function resolvePortalUrl(url: string, source?: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();

    // Not a Google link → return as-is
    if (!host.includes("google.")) return url;

    const src = (source || "").toLowerCase();

    // Extract the actual target URL from Google redirect
    // Format 1: google.com/url?q=<actual_url>&...
    // Format 2: google.com/search?q=site:naukri.com+...
    const qParam = parsed.searchParams.get("q") || "";

    if (qParam && qParam.startsWith("http")) {
      // Direct redirect — the q param IS the target URL
      return qParam;
    }

    // For Naukri: construct direct URL from job ID if present in the path
    if (src === "naukri") {
      // Try to extract naukri job ID from the URL path
      const naukriMatch = url.match(/naukri\.com\/(?:job|\/)\w*-(\d+)/i)
        || url.match(/naukri\.com\/(\d+)/i)
        || url.match(/[?&]jobId=(\d+)/i)
        || url.match(/[?&]id=(\d+)/i);
      if (naukriMatch?.[1]) {
        return `https://www.naukri.com/job/${naukriMatch[1]}`;
      }
      return "https://www.naukri.com";
    }

    // For Foundit: construct direct URL from job ID if present
    if (src === "foundit") {
      const founditMatch = url.match(/foundit\.in\/(?:job|search|detail)[\/]*(\d+)/i)
        || url.match(/[?&]jobId=(\d+)/i)
        || url.match(/[?&]id=(\d+)/i);
      if (founditMatch?.[1]) {
        return `https://www.foundit.in/job/${founditMatch[1]}`;
      }
      return "https://www.foundit.in";
    }

    // For other sources: try to extract any embedded URL from the q param
    if (qParam) {
      try {
        const innerUrl = new URL(qParam);
        if (innerUrl.hostname && !innerUrl.hostname.includes("google.")) {
          return qParam;
        }
      } catch { /* not a valid URL */ }
    }

    // Fallback: return original URL
    return url;
  } catch {
    return url;
  }
}
