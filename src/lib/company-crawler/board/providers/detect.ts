/**
 * Company Careers Crawler V2 — provider detection from a known careers URL.
 *
 * This is what lets board discovery seed from EXISTING career URLs already
 * present in Gohyred (priority-3 discovery source) WITHOUT a company list:
 * given `https://boards.greenhouse.io/acme` it returns provider=greenhouse,
 * boardId=acme. Pure and deterministic — no network access.
 *
 * Pattern coverage intentionally mirrors providers with implemented V2 drivers.
 * Exotic/enterprise ATSs (iCIMS, Oracle, SuccessFactors, ...) are detectable
 * but map to provider keys with NO driver, so discovery registers them as
 * UNSUPPORTED boards instead of guessing an unsafe public API.
 */

export interface BoardUrlDetection {
  provider: string;
  boardId: string;
}

function firstPathSegment(pathname: string): string {
  const clean = (pathname || "").split(/[/?#]/).filter(Boolean);
  return clean[0] ?? "";
}

/** First (sub)domain label, e.g. "linear.ashbyhq.com" → "linear". */
function subdomain(host: string): string {
  const labels = (host || "").toLowerCase().split(".").filter(Boolean);
  return labels.length >= 3 ? labels[0] : "";
}

export function detectBoardFromUrl(rawUrl: string | null | undefined): BoardUrlDetection | null {
  if (!rawUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl).trim());
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname || "";

  // Greenhouse: https://boards.greenhouse.io/{token} | job-boards.greenhouse.io/{token}
  if (host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io" || host.endsWith(".boards.greenhouse.io")) {
    const token = firstPathSegment(path);
    if (token) return { provider: "greenhouse", boardId: token };
  }

  // Lever: https://jobs.lever.co/{company} | {company}.lever.co | {company}.jobs.lever.co
  if (host.endsWith("jobs.lever.co") || host.endsWith(".lever.co")) {
    const id =
      host === "jobs.lever.co" ? firstPathSegment(path) : subdomain(host);
    if (id && id !== "www") return { provider: "lever", boardId: id };
  }

  // Ashby: https://jobs.ashbyhq.com/{company} | {company}.ashbyhq.com
  if (host.endsWith("ashbyhq.com")) {
    const company =
      host === "jobs.ashbyhq.com" ? firstPathSegment(path) : subdomain(host);
    if (company && company !== "www" && company !== "api") {
      return { provider: "ashby", boardId: company };
    }
  }

  // SmartRecruiters: https://jobs.smartrecruiters.com/{company}/...
  if (host.endsWith("smartrecruiters.com") || host.endsWith("smartrecruiters.jp")) {
    const company = firstPathSegment(path);
    if (company) return { provider: "smartrecruiters", boardId: company };
  }

  // Recruitee: https://{company}.recruitee.com
  if (host.endsWith(".recruitee.com")) {
    const company = subdomain(host);
    if (company && company !== "www") return { provider: "recruitee", boardId: company };
  }

  // Workable: https://apply.workable.com/{company} | {company}.applytojob.com
  if (host === "apply.workable.com") {
    const company = firstPathSegment(path);
    if (company) return { provider: "workable", boardId: company };
  }
  if (host.endsWith(".applytojob.com")) {
    const company = subdomain(host);
    if (company) return { provider: "workable", boardId: company };
  }

  // Breezy: https://{company}.breezy.hr
  if (host.endsWith(".breezy.hr")) {
    const company = subdomain(host);
    if (company && company !== "www") return { provider: "breezy", boardId: company };
  }

  // Workday: https://{tenant}.{host}.myworkdayjobs.com/{locale?}/{SiteId}
  // (driver requires host/tenant/siteId — resolved later from this URL).
  if (host.endsWith("myworkdayjobs.com")) {
    const labels = host.toLowerCase().split(".").filter(Boolean);
    if (labels.length >= 3) {
      const tenant = labels[0];
      const site = (path || "")
        .split("/")
        .filter(Boolean)
        .find((s) => !/^[a-z]{2}(-[A-Z]{2})?$/i.test(s));
      if (tenant) return { provider: "workday", boardId: site ? `${tenant}/${site}` : tenant };
    }
    return null;
  }
  if (/\.icims\.com$/.test(host)) {
    const company = firstPathSegment(path) || subdomain(host);
    if (company) return { provider: "icims", boardId: company };
  }

  return null;
}