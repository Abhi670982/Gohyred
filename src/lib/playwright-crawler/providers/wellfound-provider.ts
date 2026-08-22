import type { Page, BrowserContext } from "playwright-core";
import { BasePlaywrightProvider } from "./base-provider";
import type {
  NormalizedJob,
  ProviderFetchParams,
  ProviderPageResult,
} from "../core/types";
import { createPage, safeNavigate, safeClosePage } from "../core/page-manager";

/**
 * Wellfound (AngelList) Provider
 *
 * Strategy:
 * Wellfound search pages show COMPANY/STARTUP listings, not individual jobs.
 * Flow:
 *   1. Scrape company listing cards from search results
 *   2. Extract company page URLs
 *   3. Visit each company page to extract individual job openings
 *   4. Normalize and return jobs
 *
 * Configuration:
 *   - MAX_COMPANIES: Maximum company pages to visit (default: 5)
 *   - MAX_JOBS_PER_COMPANY: Maximum jobs to extract per company (default: 10)
 */
export class WellfoundProvider extends BasePlaywrightProvider {
  readonly source = "wellfound" as const;
  readonly maxPages = 1;
  readonly requestDelayMs = 3000;
  readonly timeoutMs = 35000;

  /** Maximum company pages to visit per query. */
  private readonly MAX_COMPANIES = 5;
  /** Maximum jobs to extract per company page. */
  private readonly MAX_JOBS_PER_COMPANY = 10;

  protected buildPageUrl(params: ProviderFetchParams, _pageNum: number): string {
    const query = params.query
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    return `https://wellfound.com/role/${query}`;
  }

  /**
   * Override fetchJobs to try Apify first, then fall back to two-level scraping.
   */
  async fetchJobs(
    context: BrowserContext,
    params: ProviderFetchParams
  ): Promise<{ jobs: NormalizedJob[]; pagesFetched: number }> {
    // Strategy 1: Apify Actor (existing maintained scraper)
    if (process.env.APIFY_TOKEN || process.env.APIFY_API_TOKEN) {
      try {
        console.log(`[${this.source}] Trying Apify actor...`);
        const { runApifyActorDirect } = await import("../core/apify-direct");
        const result = await runApifyActorDirect("wellfound", {
          keyword: params.query,
          location: params.location,
          maxItems: 30,
          timeoutMs: 60000,
        });
        if (Array.isArray(result) && result.length > 0) {
          const jobs: NormalizedJob[] = result.map((j: any) => ({
            title: j.title || j.jobTitle || "",
            company: j.company || j.companyName || "",
            location: j.location || params.location,
            description: j.description || `${j.title || ""} at ${j.company || ""}`,
            jobUrl: j.jobUrl || j.url || "",
            source: "wellfound" as const,
            externalJobId: j.sourceId || j.jobId || j.id || null,
            postedDate: j.postedDate || null,
            employmentType: j.jobType || this.detectType(j.title || ""),
            salary: j.salary || null,
            remoteType: !!(j.isRemote || (j.location || "").toLowerCase().includes("remote")),
          }));
          return { jobs, pagesFetched: 1 };
        }
      } catch (err: any) {
        console.warn(`[${this.source}] Apify failed: ${err.message}`);
      }
    }

    // Strategy 2: Two-level scraping (company → jobs)
    const allJobs: NormalizedJob[] = [];
    let pagesVisited = 0;

    try {
      // Step 1: Get company listing page
      const page = await createPage(context, {
        navigationTimeoutMs: this.timeoutMs,
        blockedResources: ["image", "media", "font"],
      });

      try {
        const url = this.buildPageUrl(params, 1);
        console.log(`[${this.source}] Fetching company listings: ${url}`);

        const navOk = await safeNavigate(page, url, this.timeoutMs);
        if (!navOk) {
          console.warn(`[${this.source}] Failed to load search page`);
          return { jobs: [], pagesFetched: 0 };
        }

        await page.waitForTimeout(3000);
        pagesVisited++;

        // Step 2: Extract company URLs from the results list
        const companyUrls = await this.extractCompanyUrls(page);
        console.log(
          `[${this.source}] Found ${companyUrls.length} company pages`
        );

        // Step 3: Visit each company page and extract jobs
        const companiesToVisit = companyUrls.slice(0, this.MAX_COMPANIES);

        for (let i = 0; i < companiesToVisit.length; i++) {
          if (params.signal?.aborted) break;

          const companyUrl = companiesToVisit[i];
          console.log(
            `[${this.source}] Visiting company ${i + 1}/${companiesToVisit.length}: ${companyUrl}`
          );

          let companyPage: Page | null = null;
          try {
            companyPage = await createPage(context, {
              navigationTimeoutMs: this.timeoutMs,
              blockedResources: ["image", "media", "font"],
            });

            const ok = await safeNavigate(
              companyPage,
              companyUrl,
              this.timeoutMs
            );
            if (!ok) continue;

            await companyPage.waitForTimeout(2000);
            pagesVisited++;

            const companyJobs = await this.extractJobsFromCompanyPage(
              companyPage
            );
            allJobs.push(
              ...companyJobs.slice(0, this.MAX_JOBS_PER_COMPANY)
            );

            console.log(
              `[${this.source}] Company ${i + 1}: found ${companyJobs.length} jobs`
            );

            // Rate limit between company pages
            if (i < companiesToVisit.length - 1) {
              await new Promise((r) => setTimeout(r, this.requestDelayMs));
            }
          } catch (err: any) {
            console.error(
              `[${this.source}] Company page failed: ${err.message}`
            );
          } finally {
            if (companyPage) await safeClosePage(companyPage);
          }
        }
      } finally {
        await safeClosePage(page);
      }
    } catch (err: any) {
      console.error(`[${this.source}] Fatal error: ${err.message}`);
    }

    return { jobs: allJobs, pagesFetched: pagesVisited };
  }

  /**
   * Extract company page URLs from the search results list.
   */
  private async extractCompanyUrls(page: Page): Promise<string[]> {
    return page
      .evaluate(() => {
        const urls: string[] = [];
        // Wellfound company cards link to /company/<slug>
        const links = document.querySelectorAll(
          'a[href*="/company/"], a[href*="/startup/"]'
        );
        for (const link of links) {
          const href = link.getAttribute("href");
          if (
            href &&
            (href.includes("/company/") || href.includes("/startup/"))
          ) {
            const fullUrl = href.startsWith("http")
              ? href
              : `https://wellfound.com${href}`;
            if (!urls.includes(fullUrl)) {
              urls.push(fullUrl);
            }
          }
        }
        return urls;
      })
      .catch(() => []);
  }

  /**
   * Extract individual job openings from a company page.
   */
  private async extractJobsFromCompanyPage(
    page: Page
  ): Promise<NormalizedJob[]> {
    return page
      .evaluate((source) => {
        const jobs: any[] = [];

        // Wellfound company pages list jobs in various formats
        // Look for job listing elements
        const jobElements = document.querySelectorAll(
          'a[href*="/job/"], a[href*="/l/"], div[class*="job"], div[class*="role"], div[class*="position"]'
        );

        const seen = new Set<string>();

        for (const el of jobElements) {
          const link = el.tagName === "A" ? el : el.querySelector("a[href]");
          if (!link) continue;

          const href = (link as HTMLAnchorElement).getAttribute("href");
          if (!href) continue;

          // Only process job/role links
          if (
            !href.includes("/job/") &&
            !href.includes("/l/") &&
            !href.includes("/role/")
          )
            continue;

          const title = (link as HTMLElement).textContent?.trim();
          if (!title || title.length < 3 || title.length > 200) continue;

          // Deduplicate by URL
          const fullUrl = href.startsWith("http")
            ? href
            : `https://wellfound.com${href}`;
          if (seen.has(fullUrl)) continue;
          seen.add(fullUrl);

          // Try to find company name from page context
          const companyEl = document.querySelector(
            'h1[class*="company"], a[class*="company"], div[class*="company-name"]'
          );
          const company = companyEl?.textContent?.trim() || "";

          // Try to find location
          const locationEl = el.querySelector(
            'div[class*="location"], span[class*="location"]'
          );
          const location = locationEl?.textContent?.trim() || null;

          jobs.push({
            title,
            company,
            location,
            description: `${title}${company ? ` at ${company}` : ""}`,
            jobUrl: fullUrl,
            source,
            externalJobId: null,
            postedDate: null,
            employmentType: title.toLowerCase().includes("intern")
              ? "internship"
              : "full-time",
            salary: null,
            remoteType:
              (location || "").toLowerCase().includes("remote") ||
              title.toLowerCase().includes("remote"),
          });
        }

        return jobs;
      }, this.source)
      .catch(() => []);
  }

  /**
   * Playwright browser-based fetch (fallback).
   */
  protected async fetchPage(
    page: Page,
    params: ProviderFetchParams,
    pageNum: number
  ): Promise<ProviderPageResult> {
    const jobs = await this.extractJobsFromCompanyPage(page);
    return {
      jobs: jobs.slice(0, this.MAX_JOBS_PER_COMPANY),
      hasNextPage: false,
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
}
