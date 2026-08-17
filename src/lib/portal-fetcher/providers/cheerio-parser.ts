import * as cheerio from "cheerio";
import { JobPortalSource } from "../adapters/base-adapter";

export function parseCheerioHtmlJobs(source: JobPortalSource, html: string, targetUrl: string): any[] {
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
          location: location || "Worldwide",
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
            console.warn("[cheerio-parser Naukri JSON Parse Warning]:", err.message);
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

  return rawJobs;
}
