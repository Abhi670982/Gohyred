import { BasePortalAdapter, PortalFetchQuery, PortalUnifiedJob } from "./base-adapter";
import { crawlFounditViaApify } from "@/lib/apify-runner";
import { fetchWithBrightDataProxy, inspectHtmlForAntiBot } from "@/lib/brightdata-proxy";
import { extractSkills } from "@/lib/skills-extractor";
import { parsePostedDate } from "@/lib/parse-posted-date";
import crypto from "crypto";

export class FounditPortalAdapter extends BasePortalAdapter {
  readonly source = "foundit" as const;

  async fetchJobs(query: PortalFetchQuery): Promise<any[]> {
    const keyword = query.keywords[0] || "software engineer";
    const location = query.location || "India";
    const page = query.page || 1;

    // 1. Primary: Apify Foundit Actor
    if (process.env.APIFY_TOKEN) {
      try {
        console.log(`[Foundit Adapter] Sourcing jobs via Apify Actor for keyword: "${keyword}"`);
        const apifyJobs = await crawlFounditViaApify({ keyword, location, maxItems: 30 });
        if (apifyJobs && apifyJobs.length > 0) {
          return apifyJobs;
        }
      } catch (apifyErr: any) {
        console.warn(`[Foundit Adapter Warning] Apify actor failed (${apifyErr.message}). Switching to fallbacks...`);
      }
    }

    // 2. Secondary: SerpAPI Google Jobs (site:foundit.in)
    const serpApiKey = process.env.SERPAPI_KEY || process.env.SERPAPI_API_KEY;
    if (serpApiKey) {
      try {
        console.log(`[Foundit Adapter] Sourcing via SerpAPI Google Jobs (site:foundit.in ${keyword})`);
        const start = (page - 1) * 10;
        const serpUrl = `https://serpapi.com/search?engine=google_jobs&q=${encodeURIComponent(`site:foundit.in ${keyword}`)}&location=${encodeURIComponent(location)}&start=${start}&api_key=${serpApiKey}`;
        const serpRes = await fetch(serpUrl);
        if (serpRes.ok) {
          const serpData = await serpRes.json();
          const serpJobs = (serpData.jobs_results || []).map((j: any) => ({
            title: j.title,
            company: j.company_name,
            location: j.location || location,
            applyUrl: j.related_links?.[0]?.link || j.share_link || "",
            description: j.description || "",
            postedText: j.detected_extensions?.posted_at || "Recently listed",
            salary: j.detected_extensions?.salary || "Not disclosed",
            sourceId: j.job_id || String(Math.random()),
            _isSerpApi: true,
          }));
          if (serpJobs.length > 0) return serpJobs;
        }
      } catch (serpErr: any) {
        console.warn(`[Foundit Adapter Warning] SerpAPI Google Jobs failed: ${serpErr.message}`);
      }
    }

    // 3. Direct Fetch Fallback
    const start = (page - 1) * 15;
    const url = `https://www.foundit.in/seeker/job-search?query=${encodeURIComponent(keyword)}&locations=${encodeURIComponent(location)}&start=${start}`;

    try {
      const res = await fetchWithBrightDataProxy(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
      });

      if (!res.ok) {
        throw new Error(`HTTP_STATUS_${res.status}: Foundit returned status ${res.status}`);
      }

      const html = await res.text();
      const antiBot = inspectHtmlForAntiBot(html);
      if (antiBot.isBlocked) {
        throw new Error(`ANTI_BOT_BLOCKED: ${antiBot.reason}`);
      }

      const cheerio = require("cheerio");
      const $ = cheerio.load(html);
      const jobs: any[] = [];

      $(".cardCard, .job-apply-card, article").each((_: number, elem: any) => {
        const title = $(elem).find(".jobTitle, .title, h3").text().trim();
        const company = $(elem).find(".companyName, .company, .subtitle").text().trim();
        const loc = $(elem).find(".location, .loc").text().trim();
        const applyUrl = $(elem).find("a").attr("href") || "";
        const posted = $(elem).find(".postedDate, .posted").text().trim();

        if (title && (company || applyUrl)) {
          jobs.push({
            title,
            company: company || "Foundit Employer",
            location: loc || location,
            applyUrl: applyUrl.startsWith("http") ? applyUrl : `https://www.foundit.in${applyUrl}`,
            postedText: posted || "Recently listed",
            _isDirect: true,
          });
        }
      });

      return jobs;
    } catch (err: any) {
      console.error(`[Foundit Adapter Error] Execution failed: ${err.message}`);
      throw err;
    }
  }

  mapToUnified(raw: any): PortalUnifiedJob {
    const title = (raw.title || "").trim();
    const company = (raw.company || "").trim();
    const location = (raw.location || "India").trim();

    const rawHashInput = `${title}${company}${location}`.toLowerCase();
    const dedupeHash = crypto.createHash("sha256").update(rawHashInput).digest("hex");

    const descText = typeof raw.description === "string" ? raw.description : "";
    const extractedSkills = extractSkills(title + " " + descText).map((s) => s.name.toLowerCase());

    const isRemote =
      location.toLowerCase().includes("remote") ||
      location.toLowerCase().includes("work from home") ||
      location.toLowerCase().includes("wfh");

    let postedAt: Date | null = new Date();
    if (raw.postedText) {
      const parsed = parsePostedDate(String(raw.postedText));
      if (parsed) postedAt = parsed.timestamp;
    }

    const { normalizeJobUrl, isValidJobUrl } = require("@/lib/job-url-integrity");
    const cleanApplyUrl = normalizeJobUrl(this.source, raw.applyUrl);
    const validUrl = cleanApplyUrl && isValidJobUrl(cleanApplyUrl) ? cleanApplyUrl : null;

    return {
      sourceId: raw.sourceId || dedupeHash.substring(0, 12),
      source: this.source,
      sourceUrl: validUrl,
      applyUrl: validUrl,
      title,
      company,
      logo: null,
      location,
      isRemote,
      employmentType: "full-time",
      experience: title.toLowerCase().includes("senior") ? "senior" : "mid",
      salary: raw.salary || "Not disclosed",
      salaryMin: null,
      salaryMax: null,
      description: descText || `Job listing from Foundit: ${title} at ${company}.`,
      postedDate: postedAt ? postedAt.toISOString() : null,
      skills: extractedSkills,
    };
  }
}
