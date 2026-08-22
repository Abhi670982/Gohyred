import { BrowserContext, Page } from "playwright-core";
import type {
  PlaywrightSource,
  NormalizedJob,
  ProviderFetchParams,
  ProviderPageResult,
} from "../core/types";
import {
  createPage,
  safeNavigate,
  safeClosePage,
} from "../core/page-manager";
import { withRetry } from "../core/retry-manager";
import { DEFAULT_RETRY_CONFIG } from "../core/retry-manager";
import type { RetryConfig } from "../core/retry-manager";

/**
 * Abstract base class for all Playwright job providers.
 * Handles page lifecycle, navigation, retry, and pagination.
 */
export abstract class BasePlaywrightProvider {
  abstract readonly source: PlaywrightSource;
  abstract readonly maxPages: number;
  abstract readonly requestDelayMs: number;
  abstract readonly timeoutMs: number;
  protected retryConfig: RetryConfig = DEFAULT_RETRY_CONFIG;

  /**
   * Fetch jobs from a single page. Must be implemented by each provider.
   */
  protected abstract fetchPage(
    page: Page,
    params: ProviderFetchParams,
    pageNum: number
  ): Promise<ProviderPageResult>;

  /**
   * Build the URL for a given page number.
   */
  protected abstract buildPageUrl(
    params: ProviderFetchParams,
    pageNum: number
  ): string;

  /**
   * Public entry point: fetch jobs across all pages.
   * Handles page creation, navigation, pagination, retry, and cleanup.
   */
  async fetchJobs(
    context: BrowserContext,
    params: ProviderFetchParams
  ): Promise<{ jobs: NormalizedJob[]; pagesFetched: number }> {
    const allJobs: NormalizedJob[] = [];
    const maxPages = params.maxPages || this.maxPages;
    let pagesFetched = 0;

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      if (params.signal?.aborted) {
        console.log(
          `[${this.source}] Aborted by signal at page ${pageNum}`
        );
        break;
      }

      let page: Page | null = null;
      try {
        page = await createPage(context, {
          navigationTimeoutMs: this.timeoutMs,
          blockedResources: ["image", "media", "font"],
        });

        const url = this.buildPageUrl(params, pageNum);
        console.log(
          `[${this.source}] Fetching page ${pageNum}/${maxPages}: ${url}`
        );

        const navSuccess = await withRetry(
          async () => {
            const ok = await safeNavigate(page!, url, this.timeoutMs);
            if (!ok) throw new Error(`Navigation failed: ${url}`);
            return ok;
          },
          this.retryConfig,
          `${this.source} page ${pageNum}`
        );

        if (!navSuccess) {
          console.warn(
            `[${this.source}] Failed to load page ${pageNum} after retries`
          );
          break;
        }

        await page.waitForTimeout(1500);

        const result = await withRetry(
          () => this.fetchPage(page!, params, pageNum),
          this.retryConfig,
          `${this.source} parse page ${pageNum}`
        );

        allJobs.push(...result.jobs);
        pagesFetched++;

        console.log(
          `[${this.source}] Page ${pageNum}: found ${result.jobs.length} jobs`
        );

        if (!result.hasNextPage) {
          console.log(`[${this.source}] No more pages after page ${pageNum}`);
          break;
        }

        if (pageNum < maxPages) {
          await new Promise((r) => setTimeout(r, this.requestDelayMs));
        }
      } catch (err: any) {
        console.error(
          `[${this.source}] Error on page ${pageNum}: ${err.message}`
        );
        break;
      } finally {
        if (page) {
          await safeClosePage(page);
        }
      }
    }

    return { jobs: allJobs, pagesFetched };
  }
}
