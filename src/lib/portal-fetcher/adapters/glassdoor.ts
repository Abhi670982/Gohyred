import { BasePortalAdapter, PortalFetchQuery, PortalUnifiedJob } from "./base-adapter";
import { classifyEmploymentType } from "@/lib/utils/classifyEmploymentType";

/**
 * Glassdoor Portal Adapter for the existing portal-fetcher system.
 *
 * The primary Glassdoor data source is the Playwright provider
 * (src/lib/playwright-crawler/providers/glassdoor-provider.ts).
 * This adapter exists to register Glassdoor in the portal-fetcher
 * registry so the UI tab works and the portal-fetcher crawler
 * doesn't throw on encountering "glassdoor" as a source.
 *
 * When the portal-fetcher runs, this adapter returns empty results
 * because the actual data comes from the Playwright system.
 */
export class GlassdoorPortalAdapter extends BasePortalAdapter {
  readonly source = "glassdoor" as const;

  async fetchJobs(_query: PortalFetchQuery): Promise<any[]> {
    // Glassdoor jobs are fetched via the Playwright provider, not here.
    // Return empty to avoid errors while keeping the source registered.
    console.log(
      "[Glassdoor Adapter] Glassdoor jobs are sourced via Playwright. Returning empty."
    );
    return [];
  }

  mapToUnified(raw: any): PortalUnifiedJob {
    const empRes = classifyEmploymentType({
      title: raw.title,
      rawType: raw.employmentType || raw.jobType,
      source: "glassdoor",
    });

    return {
      sourceId: raw.sourceId || raw.id || "",
      source: "glassdoor",
      sourceUrl: raw.sourceUrl || raw.jobUrl || "",
      applyUrl: raw.applyUrl || raw.jobUrl || null,
      title: raw.title || "",
      company: raw.company || "",
      logo: raw.logo || raw.companyLogo || null,
      location: raw.location || null,
      isRemote: raw.isRemote || false,
      employmentType: empRes.standardType,
      experience: empRes.standardType === "internship" ? "entry" : (raw.experience || raw.experienceLevel || null),
      salary: raw.salary || raw.salaryText || null,
      salaryText: raw.salaryText || raw.salary || null,
      salaryMin: raw.salaryMin || null,
      salaryMax: raw.salaryMax || null,
      description: raw.description || "",
      postedDate: raw.postedDate || null,
      postedAtISO: raw.postedAtISO || raw.postedDate || null,
      isDateless: raw.isDateless || !raw.postedDate,
      skills: raw.skills || [],
    };
  }
}
