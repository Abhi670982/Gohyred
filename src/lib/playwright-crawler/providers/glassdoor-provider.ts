import type { Page } from "playwright-core";
import { BasePlaywrightProvider } from "./base-provider";
import type {
  NormalizedJob,
  ProviderFetchParams,
  ProviderPageResult,
} from "../core/types";

/**
 * Glassdoor Playwright Provider
 *
 * Scrapes job listings from Glassdoor search results.
 * URL pattern: https://www.glassdoor.com/Job/{location}-{query}-jobs-KSCH_IC1147401,IL5,IN6_KO7,24.htm?sortBy=relevance&page={page}
 *
 * Note: Glassdoor frequently changes its DOM structure and may present
 * anti-bot challenges. This provider handles such cases gracefully by
 * failing without crashing the overall crawl.
 */
export class GlassdoorProvider extends BasePlaywrightProvider {
  readonly source = "glassdoor" as const;
  readonly maxPages = 2;
  readonly requestDelayMs = 3000;
  readonly timeoutMs = 35000;

  protected buildPageUrl(params: ProviderFetchParams, pageNum: number): string {
    const query = params.query
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const loc = params.location
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    // Glassdoor search URL
    const base = `https://www.glassdoor.com/Job/${loc}-${query}-jobs-SRCH_IL.0,${loc.length}_IN1,${pageNum > 1 ? pageNum - 1 : 0}.htm`;
    const params_str = `keyword=${encodeURIComponent(params.query)}&sortBy=relevance`;
    if (pageNum > 1) {
      return `${base}?${params_str}&p=${pageNum}`;
    }
    return `${base}?${params_str}`;
  }

  protected async fetchPage(
    page: Page,
    params: ProviderFetchParams,
    pageNum: number
  ): Promise<ProviderPageResult> {
    const jobs: NormalizedJob[] = [];

    // Check for anti-bot / CAPTCHA challenge
    const isBlocked = await page
      .$("div#px-captcha, div[class*='captcha'], div[class*='challenge']")
      .then((el) => el !== null)
      .catch(() => false);

    if (isBlocked) {
      console.warn(
        "[glassdoor] Anti-bot challenge detected. Skipping this page."
      );
      return { jobs: [], hasNextPage: false, totalResultsOnPage: 0 };
    }

    // Glassdoor uses various job card selectors
    const jobCards = await page.$$(
      "li.JobsList_jobListItem__wjTHv, ul.JobsList_jobsList__lxqCb li, li[data-test='jobListing'], li.job-card"
    );

    const cards =
      jobCards.length > 0
        ? jobCards
        : await page.$$(
            "li[data-test='jobListing'], div.job-card, div.jobCard, li.JobCard_jobCard__dCrFM"
          );

    for (const card of cards) {
      try {
        const title = await card
          .$eval(
            "a[data-test='job-title'], a.JobCard_jobTitle__GLyJ1, a.jobTitle, a[href*='/job-listing/']",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        const company = await card
          .$eval(
            "a[data-test='employer-name'], span.EmployerProfile_compactEmployerName__LE242, a.employerName, span.employer-name",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        if (!title || !company) continue;

        const location = await card
          .$eval(
            "div[data-test='emp-location'], span.JobCard_location__rCz3x, div.jobLocation, span.job-location",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        const jobUrl = await card
          .$eval(
            "a[data-test='job-title'], a.JobCard_jobTitle__GLyJ1, a.jobTitle, a[href*='/job-listing/']",
            (el: any) => el.getAttribute("href") || ""
          )
          .catch(() => "");

        const description = await card
          .$eval(
            "div[data-test='job-desc'], p.job-snippet, div.jobDescription",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        const salary = await card
          .$eval(
            "div[data-test='job-salary'], span.SalaryEstimate_baseSalary__xbox2, div.jobSalary",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        const postedText = await card
          .$eval(
            "div[data-test='job-age'], span.JobCard_listingAge__KuaxZ, span.posted-date",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        let externalId: string | null = null;
        if (jobUrl) {
          const match = jobUrl.match(/(\d{6,})/);
          if (match) externalId = match[1];
        }

        const fullUrl = jobUrl.startsWith("http")
          ? jobUrl
          : `https://www.glassdoor.com${jobUrl}`;

        jobs.push({
          title,
          company,
          location,
          description: description || `${title} at ${company}`,
          jobUrl: fullUrl,
          source: "glassdoor",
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

    // Check for next page
    const hasNextPage = await page
      .$('button[data-test="pagination-next"], a.next, button.NextArrow')
      .then((el) => el !== null)
      .catch(() => false);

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
