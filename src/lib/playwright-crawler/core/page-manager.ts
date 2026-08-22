/**
 * Playwright Crawler — Page Manager
 *
 * Creates pages from a context with proper configuration (timeouts, navigation).
 * Handles safe page cleanup and resource management.
 */

import { BrowserContext, Page } from "playwright-core";

export interface PageOptions {
  navigationTimeoutMs?: number;
  /** URL to block from loading to save bandwidth. */
  blockedResources?: string[];
}

const DEFAULT_NAV_TIMEOUT = 30000;

/**
 * Create a new page from a context with standard configuration.
 */
export async function createPage(
  context: BrowserContext,
  options?: PageOptions
): Promise<Page> {
  const page = await context.newPage();

  page.setDefaultNavigationTimeout(
    options?.navigationTimeoutMs || DEFAULT_NAV_TIMEOUT
  );
  page.setDefaultTimeout(options?.navigationTimeoutMs || DEFAULT_NAV_TIMEOUT);

  // Block heavy resources that aren't needed for job data
  if (options?.blockedResources && options.blockedResources.length > 0) {
    await page.route("**/*", (route) => {
      const resourceType = route.request().resourceType();
      const url = route.request().url();
      const shouldBlock = options.blockedResources!.some(
        (pattern) => resourceType === pattern || url.includes(pattern)
      );
      if (shouldBlock) {
        route.abort().catch(() => {});
      } else {
        route.continue().catch(() => {});
      }
    });
  }

  return page;
}

/**
 * Safely navigate to a URL. Returns true on success, false on failure.
 */
export async function safeNavigate(
  page: Page,
  url: string,
  timeoutMs?: number
): Promise<boolean> {
  try {
    await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: timeoutMs || DEFAULT_NAV_TIMEOUT,
    });
    return true;
  } catch (err: any) {
    console.error(
      `[PageManager] Navigation failed for ${url}: ${err.message}`
    );
    return false;
  }
}

/**
 * Safely close a page. Always succeeds (errors are swallowed).
 */
export async function safeClosePage(page: Page): Promise<void> {
  try {
    if (!page.isClosed()) {
      await page.close();
    }
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Wait for a selector to appear on the page with a timeout.
 */
export async function waitForSelector(
  page: Page,
  selector: string,
  timeoutMs: number = 10000
): Promise<boolean> {
  try {
    await page.waitForSelector(selector, { timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

/**
 * Extract text content safely from a page element.
 */
export async function extractText(
  page: Page,
  selector: string
): Promise<string | null> {
  try {
    const el = await page.$(selector);
    if (!el) return null;
    return await el.textContent();
  } catch {
    return null;
  }
}

/**
 * Extract attribute value safely from a page element.
 */
export async function extractAttribute(
  page: Page,
  selector: string,
  attribute: string
): Promise<string | null> {
  try {
    const el = await page.$(selector);
    if (!el) return null;
    return await el.getAttribute(attribute);
  } catch {
    return null;
  }
}
