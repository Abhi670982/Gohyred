import type { Page } from "playwright-core";
import { BasePlaywrightProvider } from "./base-provider";
import type {
  NormalizedJob,
  ProviderFetchParams,
  ProviderPageResult,
} from "../core/types";

/**
 * Wellfound (AngelList) Playwright Provider
 *
 * Scrapes startup job listings from wellfound.com.
 * URL pattern: https://wellfound.com/roles/{query}?location={location}&page={page}
 */
export class WellfoundProvider extends BasePlaywrightProvider {
  readonly source = "wellfound" as const;
  readonly maxPages = 3;
  readonly requestDelayMs = 2500;
  readonly timeoutMs = 35000;

  protected buildPageUrl(params: ProviderFetchParams, pageNum: number): string {
    const query = params.query
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const base = `https://wellfound.com/roles/${query}`;
    if (pageNum > 1) {
      return `${base}?page=${pageNum}`;
    }
    return base;
  }

  protected async fetchPage(
    page: Page,
    params: ProviderFetchParams,
    pageNum: number
  ): Promise<ProviderPageResult> {
    const jobs: NormalizedJob[] = [];

    // Wellfound uses a list of role/job cards
    const jobCards = await page.$$(
      "div.styles_component__Ey28k, div[data-test='StartupResult'], div.job-listing, div.styles_jobResult__zZGax, a[data-test='StartupResult']"
    );

    // Fallback: try generic job cards
    const cards =
      jobCards.length > 0
        ? jobCards
        : await page.$$(
            "div.startup-card, div.job-card, div[class*='job'], div[class*='role']"
          );

    for (const card of cards) {
      try {
        const title = await card
          .$eval(
            "h2, h3, a.job-title, span[class*='title'], div[class*='title']",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        const company = await card
          .$eval(
            "div[class*='company'], span[class*='company'], a[class*='company'], h4",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        if (!title || !company) continue;

        const location = await card
          .$eval(
            "div[class*='location'], span[class*='location'], div.styles_meta__TKmyV",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        const jobUrl = await card
          .$eval(
            "a[href*='/role'], a[href*='/jobs'], a.job-title",
            (el: any) => el.getAttribute("href") || ""
          )
          .catch(() => "");

        const description = await card
          .$eval(
            "div[class*='desc'], p[class*='desc'], span[class*='desc']",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        const salary = await card
          .$eval(
            "div[class*='salary'], span[class*='salary'], div[class*='compensation']",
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
          : `https://wellfound.com${jobUrl}`;

        const employmentType = this.detectType(title);

        jobs.push({
          title,
          company,
          location,
          description: description || `${title} at ${company}`,
          jobUrl: fullUrl,
          source: "wellfound",
          externalJobId: externalId,
          postedDate: null, // Wellfound rarely shows dates on listing cards
          employmentType,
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

  private detectType(title: string): string {
    const lower = title.toLowerCase();
    if (lower.includes("intern")) return "internship";
    if (lower.includes("part")) return "part-time";
    if (lower.includes("contract") || lower.includes("freelance"))
      return "contract";
    return "full-time";
  }

  private isRemote(location: string | null, title: string): boolean {
    const text = `${location || ""} ${title}`.toLowerCase();
    return text.includes("remote") || text.includes("wfh") || text.includes("anywhere");
  }
}
