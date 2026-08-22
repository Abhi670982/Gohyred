import type { Page } from "playwright-core";
import { BasePlaywrightProvider } from "./base-provider";
import type {
  NormalizedJob,
  ProviderFetchParams,
  ProviderPageResult,
} from "../core/types";

/**
 * Naukri.com Playwright Provider
 *
 * Scrapes job listings from naukri.com search results.
 * URL pattern: https://www.naukri.com/{query}-jobs-in-{location}?page={page}
 */
export class NaukriProvider extends BasePlaywrightProvider {
  readonly source = "naukri" as const;
  readonly maxPages = 3;
  readonly requestDelayMs = 2500;
  readonly timeoutMs = 30000;

  protected buildPageUrl(params: ProviderFetchParams, pageNum: number): string {
    const slug = params.query
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const locSlug = params.location
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    if (pageNum === 1) {
      return `https://www.naukri.com/${slug}-jobs-in-${locSlug}`;
    }
    return `https://www.naukri.com/${slug}-jobs-in-${locSlug}-${pageNum}`;
  }

  protected async fetchPage(
    page: Page,
    params: ProviderFetchParams,
    pageNum: number
  ): Promise<ProviderPageResult> {
    const jobs: NormalizedJob[] = [];

    // Naukri uses a list of job cards in serp-joblist
    const jobCards = await page.$$(
      "div.serp-jobList, article.jobTuple, div[data-testid='jobTuple'], li.tuple"
    );

    if (jobCards.length === 0) {
      // Try alternate selectors for different Naukri layouts
      const altCards = await page.$$("div.jobTuple, div.jobTuple-header");
      if (altCards.length === 0) {
        return { jobs: [], hasNextPage: false, totalResultsOnPage: 0 };
      }
    }

    const cards = jobCards.length > 0 ? jobCards : await page.$$("div.jobTuple, div.jobTuple-header");

    for (const card of cards) {
      try {
        const title = await card
          .$eval(
            "a.title, a.fullwidth, h2 a, a[data-jobId]",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        const company = await card
          .$eval(
            "a.subTitle, a.companyName, span.companyName, p.companyName",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        if (!title || !company) continue;

        const location = await card
          .$eval(
            "span.location, span.placeHolder, li.location span, span.jobLocation",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        const jobUrl = await card
          .$eval("a.title, a.fullwidth, h2 a, a[data-jobId]", (el: any) => {
            const href = el.getAttribute("href");
            return href || "";
          })
          .catch(() => "");

        const description = await card
          .$eval(
            "span.job-desc, p.job-desc, div.job-desc, span.jobDescription",
            (el: any) => el.textContent?.trim() || ""
          )
          .catch(() => "");

        const experience = await card
          .$eval(
            "span.exp-wrap span, li.experience span, span.jobExperience",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        const salary = await card
          .$eval(
            "span.salary, span.package, li.salary span, span.jobSalary",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        const postedText = await card
          .$eval(
            "span.date, span.posted-date, span.jobDate, span.job-posting-date",
            (el: any) => el.textContent?.trim() || null
          )
          .catch(() => null);

        // Extract job ID from data attribute or URL
        let externalId: string | null = null;
        const dataJobId = await card.getAttribute("data-jobId").catch(() => null);
        if (dataJobId) {
          externalId = dataJobId;
        } else if (jobUrl) {
          const match = jobUrl.match(/\/(\d+)(?:\/|$)/);
          if (match) externalId = match[1];
        }

        const fullUrl = jobUrl.startsWith("http")
          ? jobUrl
          : `https://www.naukri.com${jobUrl}`;

        const employmentType = this.detectEmploymentType(title);

        jobs.push({
          title,
          company,
          location,
          description: description || `${title} at ${company}`,
          jobUrl: fullUrl,
          source: "naukri",
          externalJobId: externalId,
          postedDate: postedText,
          employmentType,
          salary,
          remoteType: this.isRemote(location, title),
          skills: this.extractSkillsFromTitle(title),
        });
      } catch {
        // Skip cards that fail to parse
      }
    }

    // Check for next page
    const hasNextPage = await page
      .$("a.fright.page:not(.disabled), li.fright a.next")
      .then((el) => el !== null)
      .catch(() => false);

    return {
      jobs,
      hasNextPage: hasNextPage && pageNum < this.maxPages,
      totalResultsOnPage: jobs.length,
    };
  }

  private detectEmploymentType(title: string): string {
    const lower = title.toLowerCase();
    if (lower.includes("intern")) return "internship";
    if (lower.includes("part")) return "part-time";
    if (lower.includes("contract") || lower.includes("freelance"))
      return "contract";
    return "full-time";
  }

  private isRemote(location: string | null, title: string): boolean {
    const text = `${location || ""} ${title}`.toLowerCase();
    return (
      text.includes("remote") ||
      text.includes("wfh") ||
      text.includes("work from home") ||
      text.includes("anywhere")
    );
  }

  private extractSkillsFromTitle(title: string): string[] {
    const skills: string[] = [];
    const known = [
      "react", "node", "python", "java", "javascript", "typescript",
      "angular", "vue", "django", "flask", "spring", "aws", "docker",
      "kubernetes", "golang", "ruby", "php", "swift", "kotlin",
      "flutter", "react native", "nextjs", "next.js", "sql", "mongodb",
      "postgresql", "redis", "graphql", "terraform", "linux", "git",
    ];
    const lower = title.toLowerCase();
    for (const skill of known) {
      if (lower.includes(skill)) skills.push(skill);
    }
    return skills;
  }
}
