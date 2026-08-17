/**
 * Determines the target job source based on the job's application URL domain.
 * Enforces strict boundary rules:
 * - Greenhouse, Lever, Ashby, SmartRecruiters, Workday, Breezy, Workable -> 'careers' (COMPANY_CAREER)
 * - LinkedIn, Indeed, Internshala, Naukri, Wellfound, Foundit -> Their specific portal strings
 * - Other -> defaultSource (e.g. 'jooble', 'adzuna', 'himalayas')
 */
export function routeJobSource(applyUrl: string | null | undefined, defaultSource: string): string {
  const url = (applyUrl || "").toLowerCase();

  // 1. Company Careers Systems
  if (
    url.includes("greenhouse.io") ||
    url.includes("lever.co") ||
    url.includes("ashbyhq.com") ||
    url.includes("smartrecruiters.com") ||
    url.includes("workday.com") ||
    url.includes("myworkdayjobs.com") ||
    url.includes("recruitee.com") ||
    url.includes("phenompeople.com") ||
    url.includes("successfactors.com") ||
    url.includes("taleo.net") ||
    url.includes("icims.com") ||
    url.includes("breezy.hr") ||
    url.includes("workable.com")
  ) {
    return "careers";
  }

  // 2. Specific Job Portals
  if (url.includes("linkedin.com")) return "linkedin";
  if (url.includes("indeed.com")) return "indeed";
  if (url.includes("internshala.com")) return "internshala";
  if (url.includes("naukri.com")) return "naukri";
  if (url.includes("wellfound.com") || url.includes("angel.co")) return "wellfound";
  if (url.includes("foundit.in")) return "foundit";

  // 3. Fallback to the provider source name
  return defaultSource;
}
