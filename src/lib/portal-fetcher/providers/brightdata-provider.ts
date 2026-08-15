import { JobPortalSource } from "../adapters/base-adapter";
import { fetchWithBrightDataProxy, inspectHtmlForAntiBot } from "../../brightdata-proxy";
import { classifyCrawlerError } from "../error-classifier";
import { JobProvider, JobProviderFetchParams, JobProviderResult } from "./job-provider.interface";
import * as cheerio from "cheerio";

export class BrightDataProxyProvider implements JobProvider {
  readonly name = "BrightData";

  supportsSource(source: JobPortalSource): boolean {
    // Supports HTML Cheerio scraping for portals
    return source === "internshala" || source === "linkedin" || source === "naukri" || source === "indeed" || source === "wellfound" || source === "foundit";
  }

  async fetchJobs(params: JobProviderFetchParams): Promise<JobProviderResult> {
    const { source, keywords, location, page } = params;
    const keywordStr = keywords.join(" ");
    const encodedKeyword = encodeURIComponent(keywordStr);

    let targetUrl = "";
    if (source === "internshala") {
      targetUrl = `https://internshala.com/jobs/keyword-${encodedKeyword}/page-${page}/`;
    } else if (source === "linkedin") {
      targetUrl = `https://www.linkedin.com/jobs/search?keywords=${encodedKeyword}&location=India&start=${(page - 1) * 25}`;
    } else if (source === "indeed") {
      targetUrl = `https://in.indeed.com/jobs?q=${encodedKeyword}&l=India&start=${(page - 1) * 10}`;
    } else if (source === "naukri") {
      const slug = keywordStr.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      targetUrl = page === 1
        ? `https://www.naukri.com/${slug}-jobs-in-india`
        : `https://www.naukri.com/${slug}-jobs-in-india-${page}`;
    } else if (source === "wellfound") {
      targetUrl = `https://wellfound.com/jobs?q=${encodedKeyword}`;
    } else if (source === "foundit") {
      targetUrl = `https://www.foundit.in/seeker/job-search?query=${encodedKeyword}&locations=${encodeURIComponent(location || "India")}&start=${(page - 1) * 15}`;
    }

    const requestCount = 1;
    const retryCount = 0;

    try {
      console.log(`[BrightDataProxyProvider] Scraping ${source} via proxy URL: ${targetUrl}`);
      const res = await fetchWithBrightDataProxy(targetUrl, { timeoutMs: 12000, maxRetries: 1 });

      if (!res.ok) {
        throw { status: res.status, message: `HTTP ${res.status} from ${source} target` };
      }

      const html = await res.text();
      if (!html || html.length < 500) {
        return {
          status: "NO_DATA",
          jobs: [],
          provider: this.name,
          source,
          retryCount,
          requestCount,
        };
      }

      // Anti-bot detection: if the page is a challenge/CAPTCHA/access-denied page,
      // throw an error so classifyCrawlerError classifies it properly (FORBIDDEN)
      // and the provider chain falls back to the next provider (SerpAPI, Direct).
      const antiBot = inspectHtmlForAntiBot(html);
      if (antiBot.isBlocked) {
        throw new Error(`ANTI_BOT_BLOCKED (${antiBot.reason}): ${source} blocked BrightData proxy request at ${targetUrl}`);
      }

      const $ = cheerio.load(html);
      const rawJobs: any[] = [];

      if (source === "internshala") {
        $(".individual_internship").each((_, el) => {
          const title = $(el).find(".job-internship-name, .profile").text().trim();
          const company = $(el).find(".company-name, .company_name").text().trim();
          const location = $(el).find(".location_link, #location_names").text().trim();
          const link = $(el).attr("data-href") || $(el).find("a.view_detail_button").attr("href");
          const salary = $(el).find(".salary, .stipend").text().trim();

          if (title && company) {
            rawJobs.push({
              title,
              company,
              location: location || "India",
              url: link ? (link.startsWith("http") ? link : `https://internshala.com${link}`) : targetUrl,
              salary,
              postedDate: "Recently",
            });
          }
        });
      } else if (source === "linkedin") {
        $(".job-search-card, .base-card").each((_, el) => {
          const title = $(el).find(".base-search-card__title, h3").text().trim();
          const company = $(el).find(".base-search-card__subtitle, h4").text().trim();
          const location = $(el).find(".job-search-card__location").text().trim();
          const link = $(el).find("a.base-card__full-link").attr("href");

          if (title && company) {
            rawJobs.push({
              title,
              company,
              location: location || "India",
              url: link || targetUrl,
              postedDate: "Recently",
            });
          }
        });
      } else if (source === "foundit") {
        $(".cardCard, .job-apply-card, article, .srpResultCard, [data-job-id]").each((_, el) => {
          const title = $(el).find(".jobTitle, .title, h3, a.title").text().trim();
          const company = $(el).find(".companyName, .company, .subtitle").text().trim();
          const location = $(el).find(".location, .loc").text().trim();
          const link = $(el).find("a").attr("href") || "";

          if (title && (company || link)) {
            rawJobs.push({
              title,
              company: company || "Foundit Employer",
              location: location || "India",
              url: link ? (link.startsWith("http") ? link : `https://www.foundit.in${link}`) : targetUrl,
              postedDate: "Recently",
            });
          }
        });
      } else if (source === "naukri") {
        const scripts = $("script").toArray();
        for (const script of scripts) {
          const text = $(script).html() || "";
          if (text.includes("window._INITIAL_STATE")) {
            const match = text.match(/window\._INITIAL_STATE\s*=\s*(\{.*?\});/s);
            if (match && match[1]) {
              try {
                const state = JSON.parse(match[1]);
                const rawDetails = state?.noTuple?.jobDetails || state?.jobDetails || [];
                for (const j of rawDetails) {
                  if (j.title && (j.companyName || j.company)) {
                    rawJobs.push({
                      title: j.title,
                      company: j.companyName || j.company,
                      location: j.placeholders?.find((p: any) => p.type === "location")?.label || "India",
                      url: j.staticUrl ? `https://www.naukri.com${j.staticUrl}` : targetUrl,
                      postedDate: j.footerPlaceholder || "Recently",
                      salary: j.placeholders?.find((p: any) => p.type === "salary")?.label || "Not disclosed",
                    });
                  }
                }
              } catch (err: any) {
                console.warn("[BrightDataProxyProvider Naukri JSON Parse Warning]:", err.message);
              }
            }
          }
        }

        if (rawJobs.length === 0) {
          $(".srp-jobtuple-wrapper, article.jobTuple").each((_, el) => {
            const title = $(el).find("a.title, .title").text().trim();
            const company = $(el).find("a.subTitle, .comp-name").text().trim();
            const location = $(el).find(".locWdth, .location").text().trim();
            const link = $(el).find("a.title").attr("href") || "";

            if (title && company) {
              rawJobs.push({
                title,
                company,
                location: location || "India",
                url: link ? (link.startsWith("http") ? link : `https://www.naukri.com${link}`) : targetUrl,
                postedDate: "Recently",
              });
            }
          });
        }
      }

      if (rawJobs.length === 0) {
        return {
          status: "NO_DATA",
          jobs: [],
          provider: this.name,
          source,
          retryCount,
          requestCount,
        };
      }

      return {
        status: "SUCCESS",
        jobs: rawJobs,
        provider: this.name,
        source,
        retryCount,
        requestCount,
      };
    } catch (err: any) {
      const classification = classifyCrawlerError(err);
      console.warn(`[BrightDataProxyProvider Failed] ${source}: ${classification.message}`);

      return {
        status: "FAILED",
        jobs: [],
        provider: this.name,
        source,
        error: classification.message,
        errorCategory: classification.category,
        retryCount,
        requestCount,
      };
    }
  }
}
