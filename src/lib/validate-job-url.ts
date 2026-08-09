export const CANONICAL_DOMAINS: Record<string, string[]> = {
  linkedin: ["linkedin.com", "lnkd.in"],
  wellfound: ["wellfound.com", "angel.co"],
  indeed: ["indeed.com", "indeed.co.in"],
  internshala: ["internshala.com"],
  naukri: ["naukri.com"],
  foundit: ["foundit.in", "foundit.com", "monsterindia.com"],
  careers: ["workday.com", "myworkdayjobs.com", "greenhouse.io", "lever.co", "smartrecruiters.com", "bamboohr.com", "ashbyhq.com"],
  aggregator: ["google.com", "jooble.org", "simplyhired.com", "jobicy.com", "arbeitnow.com", "arbeitnow.co.uk", "remotive.com", "remotive.io", "himalayas.app"]
};

export function getDomainFromUrl(urlStr?: string | null): string | null {
  if (!urlStr) return null;
  try {
    const u = new URL(urlStr.startsWith("http") ? urlStr : `https://${urlStr}`);
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function validateJobSourceUrl(source: string, url?: string | null): boolean {
  if (!url) return false;
  const canonical = (source || "").toLowerCase();
  if (canonical === "careers") return true; // Direct company career listings are hosted on company domains
  if (canonical === "aggregator" && url.startsWith("dlx")) return true; // Synthetic aggregator IDs
  const domain = getDomainFromUrl(url);
  if (!domain) return false;
  const allowed = CANONICAL_DOMAINS[canonical];
  if (!allowed) return true;
  return allowed.some(d => domain === d || domain.endsWith(`.${d}`));
}
