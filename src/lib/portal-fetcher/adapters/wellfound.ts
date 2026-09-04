import { BasePortalAdapter, PortalFetchQuery, PortalUnifiedJob } from "./base-adapter";
import { crawlWellfoundViaApify } from "@/lib/apify-runner";
import { extractSkills } from "@/lib/skills-extractor";
import { resolvePostedDate, stableFallbackId } from "../utils/job-normalize";
import { classifyEmploymentType } from "@/lib/utils/classifyEmploymentType";

export class WellfoundPortalAdapter extends BasePortalAdapter {
  readonly source = "wellfound" as const;

  async fetchJobs(query: PortalFetchQuery): Promise<any[]> {
    const keyword = query.keywords[0] || "software engineer";
    const location = query.location || "India";

    // 1. Try Primary: Apify Wellfound Jobs Scraper
    if (process.env.APIFY_TOKEN) {
      try {
        console.log(`[Wellfound Adapter] Sourcing Wellfound jobs via Apify Actor for "${keyword}"...`);
        const apifyJobs = await crawlWellfoundViaApify({ keyword, location, maxItems: 40 });
        if (apifyJobs && apifyJobs.length > 0) {
          return apifyJobs;
        }
      } catch (apifyErr: any) {
        console.warn(`[Wellfound Adapter] Apify fetch failed (${apifyErr.message}). Switching to remote feeds fallback...`);
      }
    }

    // 2. Fallback: Himalayas + Arbeitnow remote feeds
    try {
      console.log(`[Wellfound Adapter] Falling back to Himalayas + Arbeitnow remote feeds...`);
      const res = await fetch(`https://himalayas.app/jobs/api?limit=30`);
      if (res.ok) {
        const data = await res.json();
        return (data.jobs || []).map((j: any) => ({
          title: j.title,
          company: j.companyName,
          location: j.locationRestrictions?.join(", ") || "Remote",
          applyUrl: j.applicationLink || j.url || "",
          description: j.description || "",
          postedText: j.pubDate || "Recently listed",
          salary: j.parentCategory || "Not disclosed",
          thumbnail: j.companyLogo,
          sourceId: String(j.id) || stableFallbackId(j.title, j.companyName, j.url),
          _isRemoteFeed: true,
        }));
      }
    } catch (feedErr: any) {
      console.warn(`[Wellfound Adapter] Remote feed fallback failed (${feedErr.message}). Returning empty list.`);
    }

    return [];
  }

  mapToUnified(raw: any): PortalUnifiedJob {
    const title = (raw.title || "").trim();
    const company = (raw.company || "").trim();
    const location = (raw.location || "Remote").trim();

    const description = typeof raw.description === "string" ? raw.description : "";
    const extractedSkills = extractSkills(title + " " + description).map((s) => s.name.toLowerCase());

    const isRemote =
      location.toLowerCase().includes("remote") ||
      location.toLowerCase().includes("work from home") ||
      location.toLowerCase().includes("wfh");

    // STABLE source ID: Wellfound URLs embed the job id; else provider id;
    // else deterministic content hash. NEVER Math.random().
    const sourceId =
      (raw.sourceId && typeof raw.sourceId === "string" && raw.sourceId.length >= 5 ? raw.sourceId : null) ||
      stableFallbackId(title, company, location, raw.applyUrl || raw.url) ||
      stableFallbackId(title, company, location);

    // REAL posting date — never defaults to crawl time.
    const { date: postedAt, isDateless } = resolvePostedDate(raw);

    const applyUrl = raw.applyUrl || raw.url || "https://wellfound.com";

    const empRes = classifyEmploymentType({
      title,
      rawType: raw.employmentType || raw.jobType,
      source: this.source,
    });

    return {
      sourceId,
      source: this.source,
      sourceUrl: applyUrl,
      applyUrl: raw.applyUrl || raw.url || null,
      title,
      company,
      logo: raw.thumbnail || null,
      location,
      isRemote,
      employmentType: empRes.standardType,
      experience: empRes.standardType === "internship" ? "entry" : (title.toLowerCase().includes("senior") ? "senior" : "mid"),
      salary: raw.salary || "Not disclosed",
      salaryMin: null,
      salaryMax: null,
      description: description.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
      postedDate: postedAt ? postedAt.toISOString() : null,
      postedAtISO: postedAt ? postedAt.toISOString() : null,
      isDateless,
      skills: extractedSkills,
    };
  }
}
