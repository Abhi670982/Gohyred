import type { Page } from "playwright-core";
import { BasePlaywrightProvider } from "./base-provider";
import type {
  NormalizedJob,
  ProviderFetchParams,
  ProviderPageResult,
} from "../core/types";

/**
 * Foundit (formerly Monster India) Playwright Provider
 *
 * Scrapes job listings from foundit.in search results.
 * URL pattern: https://www.foundit.in/search/{query}?location={location}&page={page}
 */
export class FounditProvider extends BasePlaywrightProvider {
  readonly source = "foundit" as const;
  readonly maxPages = 3;
  readonly requestDelayMs = 2500;
  readonly timeoutMs = 30000;

  protected buildPageUrl(params: ProviderFetchParams, pageNum: number): string {
    const query = encodeURIComponent(params.query);
    const loc = encodeURIComponent(params.location);
    const offset = (pageNum - 1) * 20;
    return `https://www.foundit.in/search/${query}?location=${loc}&o=${offset}&searchId=1`;
  }

  protected async fetchPage(
    page: Page,
    params: ProviderFetchParams,
    pageNum: number
  ): Promise<ProviderPageResult> {
    const jobs: NormalizedJob[] = [];

    // Foundit uses card-based layout for job listings
    const jobCards = await page.$$(
      "div.job-card, div.cardContain, div[data-job-id], article.job-card"
    );

    for (const card of jobCards) {
      try {
        const title = await card
          .$eval(
            "h2 a, a.title, span.title, a.jobTitle, div.job-title a",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        const company = await card
          .$eval(
            "span.company-name, a.company, div.companyName, span.companyName",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        if (!title || !company) continue;

        const location = await card
          .$eval(
            "span.location, div.jobLocation, span.job-location",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        const jobUrl = await card
          .$eval(
            "h2 a, a.title, a.jobTitle",
            (el: any) => el.getAttribute("href") || ""
          )
          .catch(() => "");

        const description = await card
          .$eval(
            "span.job-desc, div.job-description, p.desc",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        const salary = await card
          .$eval(
            "span.salary, div.salary, span.compensation",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        const postedText = await card
          .$eval(
            "span.posted-date, span.date, div.postedDate",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        // Extract external job ID
        let externalId: string | null = null;
        const dataJobId = await card.getAttribute("data-job-id").catch(() => null);
        if (dataJobId) {
          externalId = dataJobId;
        } else if (jobUrl) {
          const match = jobUrl.match(/\/(\d+)(?:\/|$)/);
          if (match) externalId = match[1];
        }

        const fullUrl = jobUrl.startsWith("http")
          ? jobUrl
          : `https://www.foundit.in${jobUrl}`;

        jobs.push({
          title,
          company,
          location,
          description: description || `${title} at ${company}`,
          jobUrl: fullUrl,
          source: "foundit",
          externalJobId: externalId,
          postedDate: postedText,
          employmentType: this.detectType(title),
          salary,
          remoteType: this.isRemote(location, title),
        });
      } catch {
        // Skip unparseable cards
      }
    }

    const hasNextPage = jobs.length >= 15;

    return {
      jobs,
      hasNextPage: hasNextPage && pageNum < this.maxPages,
      totalResultsOnPage: jobs.length,
    };
  }

  private detectType(title: string): string {
    const lower = title.toLowerCase();
    if (lower.includes("intern")) return "internship";
    if (lower.includes("part")) return "part-time";
    if (lower.includes("contract")) return "contract";
    return "full-time";
  }

  private isRemote(location: string | null, title: string): boolean {
    const text = `${location || ""} ${title}`.toLowerCase();
    return text.includes("remote") || text.includes("wfh");
  }
}
