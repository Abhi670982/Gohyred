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
 *
 * Actual DOM structure (verified via live testing):
 *   div.individual_internship.logged_out_jd_summary  — card container
 *     a[href*="/job/detail/"]  — title + link
 *     p.locations > span > a  — location
 *     div.row-1-item > span.desktop  — salary
 *     div.about_job > div.text  — description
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
    // Internshala uses path-based pagination: /jobs/page-N/
    return `https://internshala.com/jobs/page-${pageNum}/?keyword=${query}&location=${loc}`;
  }

  protected async fetchPage(
    page: Page,
    params: ProviderFetchParams,
    pageNum: number
  ): Promise<ProviderPageResult> {
    const jobs: NormalizedJob[] = [];

    // Verified selector: actual Internshala job card containers
    const jobCards = await page.$$(
      "div.individual_internship.logged_out_jd_summary"
    );

    if (jobCards.length === 0) {
      return { jobs: [], hasNextPage: false, totalResultsOnPage: 0 };
    }

    for (const card of jobCards) {
      try {
        // Title and job URL — both from the same anchor
        const titleLink = await card
          .$eval(
            'a[href*="/job/detail/"]',
            (el: any) => ({
              text: el.textContent?.trim() || "",
              href: el.getAttribute("href") || "",
            })
          )
          .catch(() => ({ text: "", href: "" }));

        const title = titleLink.text;
        const jobUrl = titleLink.href;

        if (!title) continue;

        // Company name — extract from card's full text (2nd line after title)
        const cardText = await card.innerText().catch(() => "");
        const lines = cardText
          .split("\n")
          .map((l: string) => l.trim())
          .filter(Boolean);
        // Lines: [title, company, "Actively hiring", location, salary, experience, desc...]
        const company =
          lines.length > 1 ? lines[1].replace(/\s+/g, " ").trim() : "";

        if (!company) continue;

        // Location — from verified selector
        const location = await card
          .$eval(
            "p.locations span a",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        // Salary — from the desktop span
        const salary = await card
          .$eval(
            "div.row-1-item .desktop",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        // Description — from about_job text
        const description = await card
          .$eval(
            "div.about_job .text",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        // Posted date — from detail-row-2 or status-success
        const postedDate = await card
          .$eval(
            "div.detail-row-2-container, div.status-success",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        // External ID — extract from URL pattern /job/detail/...-at-...-XXXXXXXXXX
        let externalId: string | null = null;
        if (jobUrl) {
          const match = jobUrl.match(/(\d{8,})$/);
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
          postedDate: postedDate,
          employmentType: isInternship ? "internship" : "full-time",
          salary,
          remoteType: this.isRemote(location, title),
        });
      } catch {
        // Skip unparseable cards
      }
    }

    // Check for next page — Internshala uses a.next_page or pagination_block links
    const hasNextPage = await page
      .$("a.next_page, a[href*='page-']")
      .then((el) => el !== null)
      .catch(() => false);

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
