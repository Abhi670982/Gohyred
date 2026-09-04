import { BasePortalAdapter, PortalFetchQuery, PortalUnifiedJob } from "./base-adapter";
import { extractSkills } from "@/lib/skills-extractor";
import { resolvePostedDate, stableFallbackId } from "../utils/job-normalize";
import { routeJobSource } from "../utils/source-router";
import { classifyEmploymentType } from "@/lib/utils/classifyEmploymentType";

export class JooblePortalAdapter extends BasePortalAdapter {
  readonly source = "jooble" as const;

  async fetchJobs(query: PortalFetchQuery): Promise<any[]> {
    const keyword = query.keywords[0] || "software engineer";
    const location = query.location || "India";
    const page = query.page || 1;

    try {
      // Lazy import to prevent circular dependency
      const { joobleProvider } = await import("../provider-chains");
      const res = await joobleProvider.fetchJobs({
        source: this.source,
        keywords: [keyword],
        location,
        page,
      });

      return res.jobs || [];
    } catch (err: any) {
      console.warn(`[Jooble Adapter] Fetch failed: ${err.message}`);
      return [];
    }
  }

  mapToUnified(raw: any): PortalUnifiedJob {
    const title = (raw.title || "").trim();
    const company = (raw.company || "").trim();
    const location = (raw.location || "India").trim();
    const applyUrl = raw.link || `https://jooble.org`;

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
    if (raw.updated) {
      const d = new Date(raw.updated);
      if (!isNaN(d.getTime())) postedAt = d;
    }
    const isDateless = !postedAt;

    const salaryText = raw.salary || "Not disclosed";

    const empRes = classifyEmploymentType({
      title,
      rawType: raw.employmentType || raw.type,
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
      salaryMin: null,
      salaryMax: null,
      description: cleanDesc || `Job listing from ${targetSource.toUpperCase()}: ${title} at ${company}.`,
      postedDate: postedAt ? postedAt.toISOString() : null,
      postedAtISO: postedAt ? postedAt.toISOString() : null,
      isDateless,
      skills: extractedSkills,
    };
  }
}
