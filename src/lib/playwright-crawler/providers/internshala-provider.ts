import type { Page } from "playwright-core";
import { BasePlaywrightProvider } from "./base-provider";
import type {
  NormalizedJob,
  ProviderFetchParams,
  ProviderPageResult,
} from "../core/types";

/**
 * Internshala Playwright Provider
 *
 * Scrapes job/internship listings from internshala.com.
 * URL pattern: https://internshala.com/jobs/search?keyword={query}&location={location}&page={page}
 */
export class InternshalaProvider extends BasePlaywrightProvider {
  readonly source = "internshala" as const;
  readonly maxPages = 3;
  readonly requestDelayMs = 2000;
  readonly timeoutMs = 30000;

  protected buildPageUrl(params: ProviderFetchParams, pageNum: number): string {
    const query = encodeURIComponent(params.query);
    const loc = encodeURIComponent(params.location);
    if (pageNum === 1) {
      return `https://internshala.com/jobs/search?keyword=${query}&location=${loc}`;
    }
    return `https://internshala.com/jobs/search?keyword=${query}&location=${loc}&page=${pageNum}`;
  }

  protected async fetchPage(
    page: Page,
    params: ProviderFetchParams,
    pageNum: number
  ): Promise<ProviderPageResult> {
    const jobs: NormalizedJob[] = [];

    // Internshala uses job listing cards
    const jobCards = await page.$$(
      "div.job-card, div.internship-card, div.job_listing, div.card-body"
    );

    if (jobCards.length === 0) {
      // Try alternate selectors
      const altCards = await page.$$("div.listing_heading, div.internshipMetaData");
      if (altCards.length === 0) {
        return { jobs: [], hasNextPage: false, totalResultsOnPage: 0 };
      }
    }

    const cards =
      jobCards.length > 0
        ? jobCards
        : await page.$$("div.listing_heading, div.internshipMetaData");

    for (const card of cards) {
      try {
        const title = await card
          .$eval(
            "h4 a, a.job-title, h3 a, a.title, div.job-title a",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        const company = await card
          .$eval(
            "p.company-name, a.company_name, span.company, div.company-name a",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        if (!title || !company) continue;

        const location = await card
          .$eval(
            "p.location span, span.location-name, div.location, span.itemTitle",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        const jobUrl = await card
          .$eval(
            "h4 a, a.job-title, h3 a, a.title",
            (el: any) => el.getAttribute("href") || ""
          )
          .catch(() => "");

        const description = await card
          .$eval(
            "p.job-desc, div.job_description, span.stipend",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        const salary = await card
          .$eval(
            "span.stipend, span.salary, span.amount",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        const postedText = await card
          .$eval(
            "span.date, span.posted-date, span.internship_date",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        let externalId: string | null = null;
        if (jobUrl) {
          const match = jobUrl.match(/\/(\d+)(?:\/|$)/);
          if (match) externalId = match[1];
        }

        const fullUrl = jobUrl.startsWith("http")
          ? jobUrl
          : `https://internshala.com${jobUrl}`;

        // Internshala is primarily internships
        const isInternship =
          title.toLowerCase().includes("intern") ||
          fullUrl.includes("/internship/");

        jobs.push({
          title,
          company,
          location,
          description: description || `${title} at ${company}`,
          jobUrl: fullUrl,
          source: "internshala",
          externalJobId: externalId,
          postedDate: postedText,
          employmentType: isInternship ? "internship" : "full-time",
          salary,
          remoteType: this.isRemote(location, title),
        });
      } catch {
        // Skip unparseable cards
      }
    }

    const hasNextPage = jobs.length >= 10;

    return {
      jobs,
      hasNextPage: hasNextPage && pageNum < this.maxPages,
      totalResultsOnPage: jobs.length,
    };
  }

  private isRemote(location: string | null, title: string): boolean {
    const text = `${location || ""} ${title}`.toLowerCase();
    return text.includes("remote") || text.includes("wfh");
  }
}
