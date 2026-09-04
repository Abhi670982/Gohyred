import { BasePortalAdapter, PortalFetchQuery, PortalUnifiedJob } from "./base-adapter";
import { extractSkills } from "@/lib/skills-extractor";
import { resolvePostedDate, extractQueryParamId, stableFallbackId } from "../utils/job-normalize";
import { classifyEmploymentType } from "@/lib/utils/classifyEmploymentType";

function sanitizeText(str: string | null | undefined): string {
  if (!str) return "";
  return str.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export class InternshalaPortalAdapter extends BasePortalAdapter {
  readonly source = "internshala" as const;

  async fetchJobs(query: PortalFetchQuery): Promise<any[]> {
    let keyword = query.keywords[0] || "react developer";
    if (keyword.includes(" OR ")) {
      keyword = keyword.split(" OR ")[0];
    }
    const page = query.page || 1;
    const url = page > 1 
      ? `https://internshala.com/jobs/keyword-${encodeURIComponent(keyword)}/page-${page}/`
      : `https://internshala.com/jobs/keyword-${encodeURIComponent(keyword)}/`;

    try {
      return await this.scrapeWithCheerio(url);
    } catch (cheerioErr: any) {
      console.warn(`[Internshala Adapter] Cheerio scrape failed: ${cheerioErr.message}`);
      return [];
    }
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

    // STABLE source ID: Internshala embeds the id in the apply URL; else
    // deterministic content hash. NEVER Math.random().
    const sourceId =
      extractQueryParamId(raw.applyUrl || raw.url, "internship_id") ||
      extractQueryParamId(raw.applyUrl || raw.url, "job_id") ||
      (raw.sourceId && typeof raw.sourceId === "string" ? raw.sourceId : null) ||
      stableFallbackId(title, company, location, raw.applyUrl || raw.url) ||
      stableFallbackId(title, company, location);

    // REAL posting date — never defaults to crawl time.
    const { date: postedAt, isDateless } = resolvePostedDate(raw);

    const applyUrl = raw.applyUrl || raw.url || "https://internshala.com";

    const empRes = classifyEmploymentType({
      title,
      rawType: raw.applyUrl && raw.applyUrl.toLowerCase().includes("/job/") ? "full-time" : "internship",
      source: this.source,
    });

    return {
      sourceId,
      source: this.source,
      sourceUrl: applyUrl,
      applyUrl: raw.applyUrl || raw.url || null,
      title,
      company,
      logo: null,
      location,
      isRemote,
      employmentType: empRes.standardType,
      experience: empRes.standardType === "internship" ? "entry" : "mid",
      salary: raw.salary || "Not disclosed",
      salaryMin: null,
      salaryMax: null,
      description: sanitizeText(description),
      postedDate: postedAt ? postedAt.toISOString() : null,
      postedAtISO: postedAt ? postedAt.toISOString() : null,
      isDateless,
      skills: extractedSkills,
    };
  }

  private async scrapeWithCheerio(url: string): Promise<any[]> {
    const cheerio = require("cheerio");
    const { fetchWithBrightDataProxy } = await import("@/lib/brightdata-proxy");
    const res = await fetchWithBrightDataProxy(url);

    if (!res.ok) throw new Error(`Internshala returned status ${res.status}`);

    const html = await res.text();
    const $ = cheerio.load(html);
    const jobs: any[] = [];

    $(".individual_internship").each((_: number, elem: any) => {
      const card = $(elem);
      const titleEl = card.find(".job-internship-name, .heading_4_5, h3.heading_4_5");
      const companyEl = card.find(".company-name, .heading_6, a.link_display_like_text");
      const locationEl = card.find(".location_link, #location_names, .locations");
      const salaryEl = card.find(".stipend, .salary");

      let salary = "Not disclosed";
      if (salaryEl.length > 0) {
        salary = salaryEl.text().trim().replace(/\s+/g, " ");
      }

      let postedEl = card.find(".status-container, .posted_by, .status-inactive");
      if (postedEl.length === 0) {
        postedEl = card.find("span, div").filter((_: number, el: any) => {
          const text = $(el).text().trim();
          return text.toLowerCase().includes("posted");
        }).first();
      }
      
      const postedText = postedEl.length > 0 ? postedEl.text().trim() : "";
      const relativeHref = titleEl.attr("href") || "";
      const applyUrl = relativeHref.startsWith("http") ? relativeHref : `https://internshala.com${relativeHref}`;

      if (titleEl.length > 0 && companyEl.length > 0) {
        jobs.push({
          title: titleEl.text().trim(),
          company: companyEl.text().trim(),
          location: locationEl.text().trim() || "Remote",
          salary: salary,
          applyUrl: applyUrl,
          postedText: postedText,
        });
      }
    });

    return jobs;
  }
}
