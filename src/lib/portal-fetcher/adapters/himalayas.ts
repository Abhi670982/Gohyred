import { BasePortalAdapter, PortalFetchQuery, PortalUnifiedJob } from "./base-adapter";
import { extractSkills } from "@/lib/skills-extractor";
import { resolvePostedDate, stableFallbackId } from "../utils/job-normalize";
import { routeJobSource } from "../utils/source-router";
import { classifyEmploymentType } from "@/lib/utils/classifyEmploymentType";

export class HimalayasPortalAdapter extends BasePortalAdapter {
  readonly source = "himalayas" as const;

  async fetchJobs(query: PortalFetchQuery): Promise<any[]> {
    const keyword = query.keywords[0] || "software engineer";
    const page = query.page || 1;

    try {
      const { himalayasProvider } = await import("../provider-chains");
      const res = await himalayasProvider.fetchJobs({
        source: this.source,
        keywords: [keyword],
        page,
      });

      return res.jobs || [];
    } catch (err: any) {
      console.warn(`[Himalayas Adapter] Fetch failed: ${err.message}`);
      return [];
    }
  }

  mapToUnified(raw: any): PortalUnifiedJob {
    const title = (raw.title || "").trim();
    // Support correct schema key 'companyName'
    const company = (raw.companyName || raw.company?.name || "").trim();
    const location = (raw.location || "Remote").trim();
    const applyUrl = raw.applicationLink || raw.url || raw.guid || `https://himalayas.app`;

    // Strict Source Separation routing
    const targetSource = routeJobSource(applyUrl, this.source) as any;

    const descText = typeof raw.description === "string" ? raw.description : "";
    const cleanDesc = descText.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    const extractedSkills = extractSkills(title + " " + cleanDesc).map((s) => s.name.toLowerCase());

    const isRemote = true; // Himalayas is remote only

    const sourceId = raw.guid || raw.id ? String(raw.guid || raw.id) : stableFallbackId(title, company, location, applyUrl);

    // Resolve date from Unix seconds (multiply by 1000)
    let postedAt: Date | null = null;
    if (raw.pubDate) {
      const timestamp = typeof raw.pubDate === "number" ? raw.pubDate * 1000 : Date.parse(raw.pubDate);
      const d = new Date(timestamp);
      if (!isNaN(d.getTime())) postedAt = d;
    }
    const isDateless = !postedAt;

    // Convert USD to INR if necessary (Himalayas lists in USD)
    let salaryMin = raw.minSalary ? Number(raw.minSalary) : null;
    let salaryMax = raw.maxSalary ? Number(raw.maxSalary) : null;
    
    // Assume USD, convert to INR for consistency
    const conversionRate = 83;
    if (salaryMin) salaryMin = Math.round(salaryMin * conversionRate);
    if (salaryMax) salaryMax = Math.round(salaryMax * conversionRate);

    let salaryText = "Not disclosed";
    if (salaryMin && salaryMax) {
      salaryText = `₹${Math.round(salaryMin / 100000)}L – ₹${Math.round(salaryMax / 100000)}L`;
    } else if (salaryMin) {
      salaryText = `₹${Math.round(salaryMin / 100000)}L+`;
    }

    const empRes = classifyEmploymentType({
      title,
      rawType: raw.employmentType || raw.jobType,
      source: targetSource,
    });

    return {
      sourceId,
      source: targetSource,
      sourceUrl: applyUrl,
      applyUrl: applyUrl,
      title,
      company,
      logo: raw.companyLogo || raw.company?.logo || null,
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
