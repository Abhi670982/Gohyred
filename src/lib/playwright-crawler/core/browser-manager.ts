/**
 * Playwright Crawler — Browser Manager
 *
 * Manages browser lifecycle: launch, reuse, and graceful shutdown.
 * Ensures no orphan browser processes and efficient resource usage.
 * A single browser instance is shared across providers within a crawl run.
 */

import { chromium, Browser, BrowserContext } from "playwright-core";

export interface BrowserManagerOptions {
  headless?: boolean;
  executablePath?: string;
  /** Extra Chromium launch args. */
  args?: string[];
  /** Per-context viewport. */
  viewport?: { width: number; height: number };
}

export class BrowserManager {
  private browser: Browser | null = null;
  private contexts: BrowserContext[] = [];
  private options: BrowserManagerOptions;
  private launched = false;

  constructor(options: BrowserManagerOptions = {}) {
    this.options = {
      headless: options.headless ?? true,
      args: options.args ?? [
        "--disable-blink-features=AutomationControlled",
        "--disable-dev-shm-usage",
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-gpu",
        "--disable-extensions",
      ],
      viewport: options.viewport ?? { width: 1366, height: 768 },
    };
  }

  /**
   * Launch a shared browser instance. Safe to call multiple times —
   * subsequent calls return the existing instance.
   */
  async launch(): Promise<Browser> {
    if (this.browser && this.browser.isConnected()) {
      return this.browser;
    }

    console.log("[BrowserManager] Launching browser...");

    this.browser = await chromium.launch({
      headless: this.options.headless,
      args: this.options.args,
    });

    this.launched = true;
    console.log("[BrowserManager] Browser launched successfully.");
    return this.browser;
  }

  /**
   * Create an isolated browser context with optional configuration.
   * Each provider should use its own context for isolation.
   * Supports optional HTTP proxy (e.g. BrightData SERP proxy).
   */
  async createContext(options?: {
    userAgent?: string;
    locale?: string;
    timezoneId?: string;
    proxy?: { server: string; username?: string; password?: string };
  }): Promise<BrowserContext> {
    const browser = await this.launch();

    const contextOptions: any = {
      userAgent:
        options?.userAgent ||
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      locale: options?.locale || "en-US",
      timezoneId: options?.timezoneId || "Asia/Kolkata",
      viewport: this.options.viewport,
    };

    if (options?.proxy) {
      contextOptions.proxy = options.proxy;
    }

    const context = await browser.newContext(contextOptions);

    this.contexts.push(context);
    return context;
  }

  /** Check if the browser is alive and connected. */
  isConnected(): boolean {
    return this.browser !== null && this.browser.isConnected();
  }

  /** Get the count of active contexts. */
  getContextCount(): number {
    return this.contexts.length;
  }

  /**
   * Gracefully close a specific context.
   */
  async closeContext(context: BrowserContext): Promise<void> {
    try {
      await context.close();
    } catch {
      // Ignore errors during cleanup
    }
    this.contexts = this.contexts.filter((c) => c !== context);
  }

  /**
   * Gracefully shut down all contexts and the browser.
   * Must be called in a finally block to prevent orphan processes.
   */
  async shutdown(): Promise<void> {
    console.log("[BrowserManager] Shutting down...");

    // Close all contexts
    for (const ctx of this.contexts) {
      try {
        await ctx.close();
      } catch {
        // Ignore
      }
    }
    this.contexts = [];

    // Close the browser
    if (this.browser) {
      try {
        await this.browser.close();
      } catch {
        // Ignore
      }
      this.browser = null;
    }

    this.launched = false;
    console.log("[BrowserManager] Shutdown complete.");
  }
}
