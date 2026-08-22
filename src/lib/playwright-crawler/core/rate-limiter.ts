/**
 * Playwright Crawler — Rate Limiter
 *
 * Enforces per-provider request pacing to avoid overloading target sites.
 * Uses a simple delay-based approach: wait N ms between requests per provider.
 */

export class RateLimiter {
  private lastRequestTime: Map<string, number> = new Map();
  private delayMs: number;

  constructor(delayMs: number = 2000) {
    this.delayMs = delayMs;
  }

  /**
   * Wait if needed to respect the rate limit for a given provider.
   * Should be called before each navigation request.
   */
  async waitIfNeeded(provider: string): Promise<void> {
    const lastTime = this.lastRequestTime.get(provider);
    const now = Date.now();

    if (lastTime !== undefined) {
      const elapsed = now - lastTime;
      if (elapsed < this.delayMs) {
        const waitTime = this.delayMs - elapsed;
        console.log(
          `[RateLimiter] Waiting ${waitTime}ms before next request to ${provider}...`
        );
        await new Promise((resolve) => setTimeout(resolve, waitTime));
      }
    }

    this.lastRequestTime.set(provider, Date.now());
  }

  /** Update the delay for a specific provider. */
  setDelay(ms: number): void {
    this.delayMs = ms;
  }

  /** Reset tracking for a provider. */
  reset(provider: string): void {
    this.lastRequestTime.delete(provider);
  }

  /** Reset all tracking. */
  resetAll(): void {
    this.lastRequestTime.clear();
  }
}
