import { BasePortalAdapter, PortalFetchQuery, PortalUnifiedJob } from "./base-adapter";
import { extractSkills } from "@/lib/skills-extractor";
import { resolvePostedDate, stableFallbackId } from "../utils/job-normalize";
import { routeJobSource } from "../utils/source-router";
import { classifyEmploymentType } from "@/lib/utils/classifyEmploymentType";

export class AdzunaPortalAdapter extends BasePortalAdapter {
  readonly source = "adzuna" as const;

  async fetchJobs(query: PortalFetchQuery): Promise<any[]> {
    const keyword = query.keywords[0] || "software engineer";
    const location = query.location || "India";
    const page = query.page || 1;

    try {
      const { adzunaProvider } = await import("../provider-chains");
      const res = await adzunaProvider.fetchJobs({
        source: this.source,
        keywords: [keyword],
        location,
        page,
      });

      return res.jobs || [];
    } catch (err: any) {
      console.warn(`[Adzuna Adapter] Fetch failed: ${err.message}`);
      return [];
    }
  }

  mapToUnified(raw: any): PortalUnifiedJob {
    const title = (raw.title || "").trim();
    const company = (raw.company?.display_name || "").trim();
    const location = (raw.location?.display_name || "India").trim();
    const applyUrl = raw.redirect_url || `https://adzuna.com`;

    // Strict Source Separation routing
    const targetSource = routeJobSource(applyUrl, this.source) as any;

    const descText = typeof raw.description === "string" ? raw.description : "";
    const cleanDesc = descText.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    const extractedSkills = extractSkills(title + " " + cleanDesc).map((s) => s.name.toLowerCase());

    const isRemote =
      location.toLowerCase().includes("remote") ||
      location.toLowerCase().includes("work from home") ||
      location.toLowerCase().includes("wfh");

    const sourceId = raw.id ? String(raw.id) : stableFallbackId(title, company, location, applyUrl);

    // Resolve date
    let postedAt: Date | null = null;
    if (raw.created) {
      const d = new Date(raw.created);
      if (!isNaN(d.getTime())) postedAt = d;
    }
    const isDateless = !postedAt;

    // Numerical salaries
    const salaryMin = raw.salary_min ? Math.round(Number(raw.salary_min)) : null;
    const salaryMax = raw.salary_max ? Math.round(Number(raw.salary_max)) : null;
    let salaryText = "Not disclosed";
    if (salaryMin && salaryMax) {
      salaryText = `₹${Math.round(salaryMin / 100000)}L – ₹${Math.round(salaryMax / 100000)}L`;
    } else if (salaryMin) {
      salaryText = `₹${Math.round(salaryMin / 100000)}L+`;
    }

    const empRes = classifyEmploymentType({
      title,
      rawType: raw.contract_time || raw.contract_type || raw.employmentType,
      source: targetSource,
    });

    return {
      sourceId,
      source: targetSource,
      sourceUrl: applyUrl,
      applyUrl: applyUrl,
      title,
      company,
      logo: null,
      location,
      isRemote,
      employmentType: empRes.standardType,
      experience: empRes.standardType === "internship" ? "entry" : (title.toLowerCase().includes("senior") ? "senior" : "mid"),
      salary: salaryText,
      salaryMin,
      salaryMax,
      description: cleanDesc || `Job listing from ${targetSource.toUpperCase()}: ${title} at ${company}.`,
      postedDate: postedAt ? postedAt.toISOString() : null,
      postedAtISO: postedAt ? postedAt.toISOString() : null,
      isDateless,
      skills: extractedSkills,
    };
  }
}
