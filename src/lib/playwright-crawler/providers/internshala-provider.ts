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
 *
 * ROOT CAUSE (fixed): Internshala completely ignores query-string parameters
 * like ?keyword=... or ?location=... — the site only honours keyword and
 * location when they are embedded in the URL PATH as slugs:
 *
 *   Keyword only  : /internships/keywords-{keyword-slug}/
 *   Keyword + loc : /internships/keywords-{keyword-slug}-in-{location-slug}/
 *   Pagination    : /internships/keywords-{keyword-slug}-in-{location-slug}/page-{N}/
 *
 * The old code was sending ?keyword=... which Internshala silently ignored,
 * causing the site to return its full unfiltered listing every time.
 *
 * DOM structure for listing cards:
 *   div.individual_internship  — card container (works for both jobs & internships)
 *     a[href*="/job/detail/"], a[href*="/internship/detail/"]  — title + link
 *     p.locations > span > a  — location
 *     div.row-1-item > span.desktop  — salary/stipend
 *     div.about_job > div.text  — description snippet
 */
export class InternshalaProvider extends BasePlaywrightProvider {
  readonly source = "internshala" as const;
  readonly maxPages = 3;
  readonly requestDelayMs = 2000;
  readonly timeoutMs = 30000;

  protected buildPageUrl(params: ProviderFetchParams, pageNum: number): string {
    // Convert keyword to a URL-safe slug (spaces -> hyphens, lowercase)
    const keywordSlug = params.query
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

    // Build location slug only when a meaningful location is provided
    const rawLocation = (params.location || "").trim();
    const locationSlug = rawLocation
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

    // Internshala recognises location as part of the path:
    //   /internships/keywords-{kw}/                (no location)
    //   /internships/keywords-{kw}-in-{loc}/       (with location)
    const basePath = locationSlug
      ? `/internships/keywords-${keywordSlug}-in-${locationSlug}/`
      : `/internships/keywords-${keywordSlug}/`;

    if (pageNum === 1) {
      return `https://internshala.com${basePath}`;
    }
    // Internshala pagination: append page-N/ inside the base path
    return `https://internshala.com${basePath}page-${pageNum}/`;
  }

  protected async fetchPage(
    page: Page,
    params: ProviderFetchParams,
    pageNum: number
  ): Promise<ProviderPageResult> {
    const jobs: NormalizedJob[] = [];

    // Internshala uses div.individual_internship for both jobs and internships.
    // The logged_out_jd_summary subclass may be absent on some pages, so we
    // use the broader parent selector to maximise card coverage.
    const jobCards = await page.$$("div.individual_internship");

    if (jobCards.length === 0) {
      return { jobs: [], hasNextPage: false, totalResultsOnPage: 0 };
    }

    for (const card of jobCards) {
      try {
        // Title and job URL — anchor links to /job/detail/ or /internship/detail/
        const titleLink = await card
          .$eval(
            'a[href*="/job/detail/"], a[href*="/internship/detail/"]',
            (el: any) => ({
              text: el.textContent?.trim() || "",
              href: el.getAttribute("href") || "",
            })
          )
          .catch(() => ({ text: "", href: "" }));

        const title = titleLink.text;
        const jobUrl = titleLink.href;

        if (!title) continue;

        // Company name — extract from card's full text (2nd non-empty line after title)
        const cardText = await card.innerText().catch(() => "");
        const lines = cardText
          .split("\n")
          .map((l: string) => l.trim())
          .filter(Boolean);
        // Lines: [title, company, "Actively hiring", location, salary, experience, desc...]
        const company =
          lines.length > 1 ? lines[1].replace(/\s+/g, " ").trim() : "";

        if (!company) continue;

        // Location — from verified selector; fall back to params.location
        const location = await card
          .$eval(
            "p.locations span a, .location_link, #location_names",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        // Salary / Stipend — desktop label
        const salary = await card
          .$eval(
            "div.row-1-item .desktop, .stipend, .salary",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        // Description snippet
        const description = await card
          .$eval(
            "div.about_job .text",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        // Posted date
        const postedDate = await card
          .$eval(
            "div.detail-row-2-container, div.status-success",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        // External ID — extract numeric ID from URL tail
        let externalId: string | null = null;
        if (jobUrl) {
          const match = jobUrl.match(/(\d{6,})(?:\/|$)/);
          if (match) externalId = match[1];
        }

        const fullUrl = jobUrl.startsWith("http")
          ? jobUrl
          : `https://internshala.com${jobUrl}`;

        const isInternship =
          title.toLowerCase().includes("intern") ||
          fullUrl.includes("/internship/");

        jobs.push({
          title,
          company,
          location: location || params.location || null,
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
        // Skip unparseable cards silently
      }
    }

    // Check for next page — Internshala uses a.next_page anchor
    const hasNextPage = await page
      .$("a.next_page")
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
